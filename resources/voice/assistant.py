"""Local JARVIS worker. One owned process, cached models, bounded in-memory audio.

Only newline-delimited JSON on stdin/stdout crosses the Electron boundary.
The parent terminates this process on Stop, lock, suspend or renderer loss.
"""
import argparse
from collections import deque
import json
import os
from pathlib import Path
import queue
import re
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
os.environ.setdefault('HF_HUB_OFFLINE', '1')
os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY', '1')
os.environ.setdefault('OMP_NUM_THREADS', '2')
RATE = 16000
FRAME = 1280
WAKE_PREFIX = re.compile(r'^\s*(?:(?:hey|hi|okay|ok)\s+)?(?:jarvis|jervis)\b[\s,.:;!?-]*', re.I)


def clean_transcript(text, wake):
    text = text.strip()
    if re.fullmatch(r'\[.*\]|\(.*\)', text):
        return ''
    if wake:
        text = WAKE_PREFIX.sub('', text)
    return text.strip()[:2000]


def validate_request(value):
    if not isinstance(value, dict) or type(value.get('id')) is not int or value['id'] < 1:
        raise ValueError('Invalid speech request identifier.')
    action = value.get('action')
    allowed = {'id', 'action'}
    if action == 'speak':
        allowed.update(('text', 'natural', 'voice'))
    if action in ('wake', 'test-wake'):
        allowed.add('chime')
    if 'chime' in value and type(value['chime']) is not bool:
        raise ValueError('Invalid wake chime setting.')
    if action not in ('detect', 'listen', 'wake', 'test-wake', 'speak') or set(value) - allowed:
        raise ValueError('Unsupported speech request.')
    if 'voice' in value and value['voice'] not in ('british', 'george', 'heart', 'ryan', 'alan'):
        raise ValueError('Invalid voice selection.')
    if 'natural' in value and type(value['natural']) is not bool:
        raise ValueError('Invalid voice selection.')
    if action == 'speak' and (not isinstance(value.get('text'), str) or not 1 <= len(value['text'].strip()) <= 1200):
        raise ValueError('Invalid spoken reply.')
    return value


class RoomLevel:
    """Apply bounded microphone gain; leave the original hardware level available for diagnostics."""
    def __init__(self, np):
        self.np = np
        self.noise = .0005
        self.gain = 1.0

    def process(self, pcm):
        np = self.np
        values = pcm.astype(np.float32)
        values -= values.mean()
        rms = float(np.sqrt(np.mean(values ** 2))) / 32768
        if rms < self.noise * 2 or rms < .001:
            self.noise = max(.00015, min(.012, .95 * self.noise + .05 * rms))
        # Do not turn a quiet room into a loud input to the wake detector.
        target = min(8.0, .065 / max(.0001, rms)) if rms > max(.0012, self.noise * 2.5) else 1.0
        self.gain += (.7 if target < self.gain else .45) * (target - self.gain)
        peak = float(np.max(np.abs(values)))
        gain = min(self.gain, 30000 / max(peak, 1.0))
        return np.rint(values * gain).astype(np.int16), rms


class Endpoint:
    def __init__(self, minimum=0):
        self.elapsed = 0.0
        self.quiet = 0.0
        self.voiced = 0.0
        self.heard = False
        self.minimum = minimum

    def push(self, speech):
        self.elapsed += FRAME / RATE
        if speech:
            self.voiced += FRAME / RATE
            self.heard = self.voiced >= .16
            self.quiet = 0.0
        else:
            self.quiet += FRAME / RATE
        return self.elapsed >= 18 or (not self.heard and self.elapsed >= 5) or (self.heard and self.quiet >= 1.30 and self.elapsed >= self.minimum)


class WakeGate:
    """Check promising acoustic matches against the actual words before waking the room."""
    def __init__(self, engines):
        self.engines = engines
        self.recent = deque(maxlen=3)
        self.pending = 0
        self.cooldown = 0

    def accept(self, score, pre_roll):
        self.recent.append(score)
        if self.cooldown:
            self.cooldown -= 1
            return False
        if self.pending:
            self.pending -= 1
            if self.pending:
                return False
            started = time.monotonic()
            matched = self.engines.verify_wake(pre_roll)
            self.recent.clear()
            # Bound repeated checks during background speech while allowing a deliberate retry.
            self.cooldown = max(8, min(24, round(1.3 * (time.monotonic() - started) * RATE / FRAME)))
            return matched
        # Wait three frames for the last syllable. A single strong peak also qualifies.
        if score >= .38 or sum(value >= .10 for value in self.recent) >= 2:
            self.pending = 3
        return False


class Engines:
    def __init__(self, runtime, voice_overlay=None):
        import numpy as np
        import sounddevice as sd
        self.np, self.sd, self.runtime = np, sd, Path(runtime)
        self.stt = self.stt_path = self.wake = self.vad = None
        self.kokoro = None
        self.tts = self.tts_model = None
        self.voice_overlay = voice_overlay
        self.pre_roll_only = False
        self.wake_verifier = None

    def enhanced_root(self):
        # The Electron worker passes the per-user tts directory when using the portable runtime.
        return (self.voice_overlay.parent if self.voice_overlay else self.runtime) / 'enhanced-v1'

    def recognition_path(self):
        enhanced = self.enhanced_root() / 'small.en'
        return enhanced if (enhanced / 'READY').is_file() else self.runtime / 'stt'

    def prepare_recognition(self):
        model = self.recognition_path()
        if self.stt is None or self.stt_path != model:
            from faster_whisper import WhisperModel
            if model == self.runtime / 'stt' and self.wake_verifier is not None:
                self.stt = self.wake_verifier
            else:
                self.stt = WhisperModel(str(model), device='cpu', compute_type='int8', cpu_threads=3, num_workers=1, local_files_only=True)
            self.stt_path = model

    def prepare_vad(self):
        if self.vad is None:
            from openwakeword.vad import VAD
            self.vad = VAD(str(self.runtime / 'wake/silero_vad.onnx'), n_threads=1)

    def prepare_wake(self):
        if self.wake is None:
            from openwakeword.model import Model
            self.wake = Model(wakeword_models=[str(self.runtime / 'wake/hey_jarvis_v0.1.onnx')], inference_framework='onnx',
                              melspec_model_path=str(self.runtime / 'wake/melspectrogram.onnx'),
                              embedding_model_path=str(self.runtime / 'wake/embedding_model.onnx'), ncpu=1)
        self.wake.reset()
        if self.wake_verifier is None:
            if self.stt_path == self.runtime / 'stt':
                self.wake_verifier = self.stt
            else:
                from faster_whisper import WhisperModel
                self.wake_verifier = WhisperModel(str(self.runtime / 'stt'), device='cpu', compute_type='int8',
                                                 cpu_threads=3, num_workers=1, local_files_only=True)

    def verify_wake(self, frames):
        audio = self.np.frombuffer(b''.join(frames), self.np.int16).astype(self.np.float32) / 32768
        audio -= audio.mean()
        peak = float(self.np.max(self.np.abs(audio)))
        if peak < .001:
            return False
        audio *= min(12, .80 / peak)
        segments, _ = self.wake_verifier.transcribe(audio, language='en', beam_size=2, best_of=1,
                                                    temperature=0, condition_on_previous_text=False,
                                                    vad_filter=False, max_new_tokens=18)
        for segment in segments:
            if segment.no_speech_prob <= .70 and re.search(r"\bhey[\s,.!?-]+j(?:ar|er)v[ia]s\b", segment.text, re.I):
                return True
        return False

    def voice_files(self, prefer_ryan):
        ryan = self.runtime / 'tts/en_US-ryan-high.onnx'
        if self.voice_overlay and not ryan.is_file():
            ryan = self.voice_overlay / ryan.name
        if prefer_ryan and ryan.is_file():
            return ryan, Path(__file__).with_name(ryan.name + '.json'), 'Ryan · local'
        alan = self.runtime / 'tts/en_GB-alan-medium.onnx'
        label = 'Alan · local (install local voice for Ryan)' if prefer_ryan else 'Alan · local'
        return alan, Path(str(alan) + '.json'), label

    def prepare_voice(self, model, config_file):
        if self.tts is None or self.tts_model != model:
            import onnxruntime as ort
            from piper import PiperVoice
            from piper.config import PiperConfig
            options = ort.SessionOptions()
            options.intra_op_num_threads = 2
            options.inter_op_num_threads = 1
            options.add_session_config_entry('session.intra_op.allow_spinning', '0')
            session = ort.InferenceSession(str(model), sess_options=options, providers=['CPUExecutionProvider'])
            self.tts = PiperVoice(session=session, config=PiperConfig.from_dict(json.loads(config_file.read_text(encoding='utf-8'))))
            self.tts_model = model
        return self.tts

    def synthesize(self, text, model, config_file):
        from piper import SynthesisConfig
        return self.prepare_voice(model, config_file).synthesize(text, syn_config=SynthesisConfig(length_scale=1.03, noise_scale=.55, noise_w_scale=.65, volume=.8))

    def audio_device(self, direction, desired_rate):
        """Prefer the connected EMEET pair, testing formats before opening the stream."""
        sd = self.sd
        devices = sd.query_devices()
        host_apis = sd.query_hostapis()
        channels = 'max_' + direction + '_channels'
        check = sd.check_input_settings if direction == 'input' else sd.check_output_settings
        candidates = [i for i, d in enumerate(devices) if d[channels] and 'emeet' in d['name'].lower()]
        candidates.sort(key=lambda i: ('officecore m0' not in devices[i]['name'].lower(),
                                       host_apis[devices[i]['hostapi']]['name'] != 'Windows WASAPI'))
        default = sd.default.device[0 if direction == 'input' else 1]
        if default >= 0 and default not in candidates:
            candidates.append(default)
        for index in candidates:
            device = devices[index]
            native_rate = int(device['default_samplerate'])
            rates = (native_rate, desired_rate) if direction == 'output' else (desired_rate, native_rate)
            for rate in dict.fromkeys(rates):
                try:
                    check(device=index, channels=1, dtype='int16', samplerate=rate)
                except (ValueError, sd.PortAudioError):
                    continue
                return index, rate, device['name'][:200]
        raise RuntimeError('No usable ' + direction + ' device. Check the speakerphone in Windows Sound settings.')

    def convert_pcm(self, data, source_rate, target_rate):
        if source_rate == target_rate:
            return data
        # Polyphase filtering avoids aliasing high frequencies into the wake-word band.
        from scipy.signal import resample_poly
        from math import gcd
        divisor = gcd(source_rate, target_rate)
        samples = self.np.frombuffer(data, dtype=self.np.int16).astype(self.np.float32)
        resampled = resample_poly(samples, target_rate // divisor, source_rate // divisor)
        return self.np.clip(self.np.rint(resampled), -32768, 32767).astype(self.np.int16).tobytes()

    def speak(self, text, emit, prefer_ryan=True, voice=None):
        selected = voice or ('british' if prefer_ryan else 'alan')
        directory = self.enhanced_root() / 'kokoro'
        if selected in ('british', 'george', 'heart') and (directory / 'READY').is_file():
            from kokoro_voice import KokoroVoice
            if self.kokoro is None:
                self.kokoro = KokoroVoice(directory)
            chunks = self.kokoro.synthesize(text, selected)
            name = ('JARVIS British' if selected == 'british' else 'Kokoro ' + selected.title()) + ' · local'
        else:
            model, config_file, name = self.voice_files(selected == 'ryan')
            if selected in ('british', 'george', 'heart'):
                name = model.stem.split('-')[1].title() + ' · install enhanced voice for Kokoro'
            chunks = ((chunk.audio_int16_bytes, chunk.sample_rate) for chunk in self.synthesize(text, model, config_file))
        emit(phase='speaking', voiceName=name)
        self.play_speech(chunks, emit)

    def play_speech(self, chunks, emit):
        # Synthesis can take longer than the clip it produces on a CPU. Render ahead
        # while the current clip plays, and only open a stream once its PCM is ready.
        from concurrent.futures import ThreadPoolExecutor
        chunks = iter(chunks)
        clip = next(chunks, None)
        if clip is None:
            raise RuntimeError('The selected voice generated no speech.')
        device, rate, name = self.audio_device('output', clip[1])
        channels = 1
        if self.sd.query_devices(device)['max_output_channels'] >= 2:
            try:
                self.sd.check_output_settings(device=device, samplerate=rate, channels=2, dtype='int16')
                channels = 2
            except (ValueError, self.sd.PortAudioError):
                pass
        with ThreadPoolExecutor(max_workers=1) as producer:
            while clip is not None:
                following = producer.submit(next, chunks, None)
                pcm = self.convert_pcm(clip[0], clip[1], rate)
                if channels == 2:
                    pcm = self.np.repeat(self.np.frombuffer(pcm, self.np.int16), 2).tobytes()
                emit(phase='speaking', outputName=name)
                with self.sd.RawOutputStream(device=device, samplerate=rate, channels=channels, dtype='int16', latency='high') as output:
                    output.write(pcm)
                clip = following.result()

    def detect(self):
        index, rate, name = self.audio_device('input', RATE)
        _, _, speaker = self.audio_device('output', 22050)
        for file in ['stt/model.bin', 'wake/hey_jarvis_v0.1.onnx', 'wake/silero_vad.onnx', 'tts/en_GB-alan-medium.onnx']:
            if not (self.runtime / file).is_file():
                raise RuntimeError('Local voice files are missing. Reinstall the WallTouch voice runtime.')
        with self.sd.RawInputStream(device=index, samplerate=rate, channels=1, dtype='int16', blocksize=round(FRAME * rate / RATE)):
            pass
        return dict(available=True, inputReady=True, inputName=name, outputName=speaker, recognizer=self.recognizer_name())

    def wake_chime(self):
        # The input callback stays open while this short, nonverbal cue plays.
        try:
            device, rate, _ = self.audio_device('output', 24000)
            t = self.np.arange(round(rate * .115), dtype=self.np.float32) / rate
            tone = self.np.sin(2 * self.np.pi * (670 * t + 1250 * t * t)) * self.np.sin(self.np.pi * t / .115) ** 2
            with self.sd.RawOutputStream(device=device, channels=1, samplerate=rate, dtype='int16') as stream:
                stream.write((tone * 4000).astype(self.np.int16).tobytes())
        except (RuntimeError, ValueError, self.sd.PortAudioError):
            pass  # An unavailable output must not interrupt command capture.

    def capture(self, hands_free, emit, *, wake_test=False, chime=True):
        self.prepare_vad()
        if hands_free:
            self.prepare_wake()
        self.vad.reset_states()
        frames = queue.Queue(maxsize=125)
        overflow = False
        gain = RoomLevel(self.np)

        def callback(data, count, timing, status):
            nonlocal overflow
            if status.input_overflow:
                overflow = True
            try:
                frames.put_nowait(bytes(data))
            except queue.Full:
                overflow = True

        pre_roll = deque(maxlen=25)  # Two seconds preserve a command spoken directly after the wake phrase.
        captured = []
        waiting = hands_free
        endpoint = Endpoint(minimum=2.4 if hands_free else 0)
        gate = WakeGate(self) if hands_free else None
        peak_score = 0.0
        frames_seen = 0
        last_level = 0.0
        loudest = 0.0
        clipped = 0
        index, rate, name = self.audio_device('input', RATE)
        if rate != RATE:
            self.convert_pcm(bytes(round(FRAME * rate / RATE) * 2), rate, RATE)
        with self.sd.RawInputStream(device=index, samplerate=rate, channels=1, dtype='int16', blocksize=round(FRAME * rate / RATE), callback=callback):
            emit(phase='wake' if waiting else 'listening', inputReady=True, available=True,
                 inputName=name, recognizer=self.recognizer_name())
            while True:
                try:
                    data = frames.get(timeout=2)
                except queue.Empty:
                    raise RuntimeError('No microphone audio is arriving. Check the microphone connection.')
                if overflow and waiting:
                    # Discard the discontinuity and re-arm instead of losing hands-free mode.
                    overflow = False
                    pre_roll.clear()
                    self.wake.reset()
                    gate = WakeGate(self)
                    while not frames.empty():
                        try:
                            frames.get_nowait()
                        except queue.Empty:
                            break
                    continue
                if overflow:
                    raise RuntimeError('Microphone audio was interrupted. Try again after other busy tasks finish.')
                data = self.convert_pcm(data, rate, RATE)
                samples = self.np.frombuffer(data, dtype=self.np.int16)
                raw_peak = int(self.np.max(self.np.abs(samples.astype(self.np.int32))))
                samples, level = gain.process(samples)
                if not waiting or wake_test:
                    loudest = max(loudest, level)
                    clipped += int(raw_peak >= 32760)
                if time.monotonic() - last_level >= .25:
                    emit(inputLevel=min(1.0, level * 8))
                    last_level = time.monotonic()
                if waiting:
                    pre_roll.append(data)
                    score = max(self.wake.predict(samples).values())
                    frames_seen += 1
                    peak_score = max(peak_score, float(score))
                    matched = gate.accept(score, pre_roll)
                    if wake_test and (matched or frames_seen >= 100):
                        quality = "clipping" if clipped >= 3 else "silent" if loudest < .001 else "quiet" if loudest < .012 else "good"
                        emit(wakeMatched=matched, wakePeak=peak_score, inputLevel=0, signalQuality=quality)
                        if matched and chime:
                            self.wake_chime()
                        return None
                    if not matched:
                        continue
                    waiting = False
                    captured = list(pre_roll)
                    self.vad.reset_states()
                    emit(phase='listening')
                    if chime:
                        self.wake_chime()
                    continue
                captured.append(data)
                speech = float(self.vad.predict(samples, frame_size=640)) >= .45
                if endpoint.push(speech):
                    break
        self.pre_roll_only = hands_free and not endpoint.heard
        meter = "clipping" if clipped >= 3 else "silent" if loudest < .001 else "quiet" if loudest < .012 else "good"
        emit(inputLevel=0, signalQuality=meter)
        if not endpoint.heard and not hands_free:
            return None
        audio = self.np.frombuffer(b''.join(captured), dtype=self.np.int16).astype(self.np.float32) / 32768
        # Keep word-to-word dynamics intact when boosting a distant utterance for Whisper.
        audio -= audio.mean()
        peak = float(self.np.max(self.np.abs(audio)))
        return audio * min(8.0, .75 / max(.001, peak)) if peak < .20 else audio

    def recognizer_name(self):
        size = 'small.en' if self.recognition_path().name == 'small.en' else 'base.en'
        return 'Local Whisper ' + size + ' · Hey Jarvis'

    def transcribe(self, audio, hands_free=False):
        self.prepare_recognition()
        return self.decode(self.stt, audio, hands_free, require_wake=self.pre_roll_only)

    @staticmethod
    def decode(model, audio, hands_free, require_wake=False):
        segments, _ = model.transcribe(audio, initial_prompt='Hey Jarvis.' if hands_free else None, language='en', beam_size=4, best_of=1, temperature=0.0,
                                         condition_on_previous_text=False, word_timestamps=True, vad_filter=True,
                                         vad_parameters=dict(threshold=.32, min_speech_duration_ms=100, min_silence_duration_ms=500, speech_pad_ms=260))
        parts, words = [], []
        for segment in segments:
            if segment.no_speech_prob > .6:
                continue
            parts.append(segment.text)
            words.extend(word for word in (segment.words or []) if word.word.strip())
        raw = ' '.join(parts)
        if require_wake and not WAKE_PREFIX.match(raw):
            return dict(transcript='', confidence=0.0)
        text = clean_transcript(raw, hands_free)
        prefix = WAKE_PREFIX.match(''.join(word.word for word in words)) if hands_free else None
        offset, probabilities = 0, []
        for word in words:
            offset += len(word.word)
            if prefix is None or offset > prefix.end():
                probabilities.append(word.probability)
        confidence = sum(probabilities) / len(probabilities) if text and probabilities else 0.0
        return dict(transcript=text, confidence=max(0.0, min(1.0, confidence)))


def serve(runtime, source=sys.stdin, destination=sys.stdout, voice_overlay=None):
    engines = None
    for line in source:
        request = None
        request_id = 0
        def emit(**fields):
            destination.write(json.dumps(dict(id=request_id, **fields), ensure_ascii=True, allow_nan=False) + '\n')
            destination.flush()
        try:
            if len(line) > 8192:
                raise ValueError('Speech request is too large.')
            request = validate_request(json.loads(line))
            request_id = request['id']
            if engines is None:
                engines = Engines(runtime, voice_overlay)
            action = request['action']
            if action == 'detect':
                emit(**engines.detect())
            elif action == 'speak':
                engines.speak(request['text'].strip(), emit, request.get('natural', True), request.get('voice'))
            elif action == 'test-wake':
                engines.capture(True, emit, wake_test=True, chime=request.get('chime', True))
            else:
                audio = engines.capture(action == 'wake', emit, chime=request.get('chime', True))
                if audio is None:
                    emit(transcript='', confidence=0)
                else:
                    emit(phase='transcribing')
                    emit(**engines.transcribe(audio, action == 'wake'))
            emit(done=True)
        except Exception as error:
            # Only a bounded diagnostic crosses IPC. No audio/transcript is logged or written to disk.
            emit(error=('Voice failed: ' + str(error))[:450], done=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--runtime', required=True)
    parser.add_argument('--voice-overlay', type=Path)
    parser.add_argument('--check-wake', action='store_true')
    args = parser.parse_args()
    if args.check_wake:
        engine = Engines(Path(args.runtime), args.voice_overlay)
        try:
            for attempt in range(3):
                input("Press Enter when you are at your usual speaking spot. ")
                def report(**status):
                    if status.get('phase') == 'wake':
                        print(status.get('inputName', 'Microphone') + ' is ready. Say Hey Jarvis now.', flush=True)
                    if 'wakeMatched' in status:
                        if status['wakeMatched']:
                            print('Recognized Hey Jarvis.', flush=True)
                        else:
                            print('Wake word missed. Input level: ' + status['signalQuality'] + '.', flush=True)
                engine.capture(True, report, wake_test=True)
        except (EOFError, KeyboardInterrupt):
            pass
    else:
        serve(Path(args.runtime), voice_overlay=args.voice_overlay)
