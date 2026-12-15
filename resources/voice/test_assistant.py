import importlib.util
import pathlib
import tempfile
import unittest
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location('assistant', pathlib.Path(__file__).with_name('assistant.py'))
assistant = importlib.util.module_from_spec(spec)
spec.loader.exec_module(assistant)


class VoicePipelineTests(unittest.TestCase):
    def test_local_voice_choice_on_new_and_existing_installations(self):
        with tempfile.TemporaryDirectory() as temp:
            engine = assistant.Engines.__new__(assistant.Engines)
            engine.voice_overlay = None
            engine.runtime = pathlib.Path(temp)
            folder = engine.runtime / 'tts'
            folder.mkdir()
            self.assertIn('Alan', engine.voice_files(True)[2])
            (folder / 'en_US-ryan-high.onnx').touch()
            model, config, name = engine.voice_files(True)
            self.assertEqual(model.name, 'en_US-ryan-high.onnx')
            self.assertEqual(name, 'Ryan · local')
            self.assertEqual(assistant.json.loads(config.read_text(encoding='utf8'))['num_symbols'], 130)
            self.assertEqual(engine.voice_files(False)[0].name, 'en_GB-alan-medium.onnx')
            engine.voice_overlay = engine.runtime / 'overlay'
            engine.voice_overlay.mkdir()
            model.rename(engine.voice_overlay / model.name)
            self.assertEqual(engine.voice_files(True)[0].parent, engine.voice_overlay)

    def test_speakerphone_is_selected_per_direction_at_supported_rate(self):
        devices = [
            dict(name='Built-in', max_input_channels=2, max_output_channels=2, hostapi=0, default_samplerate=44100),
            dict(name='Mic (EMEET OfficeCore M0 Plus)', max_input_channels=1, max_output_channels=0, hostapi=1, default_samplerate=48000),
            dict(name='EMEET OfficeCore M0 Plus', max_input_channels=0, max_output_channels=2, hostapi=1, default_samplerate=48000)
        ]
        def check(**args):
            if args['samplerate'] != 48000:
                raise ValueError('Unsupported format')
        engine = assistant.Engines.__new__(assistant.Engines)
        engine.sd = SimpleNamespace(query_devices=lambda: devices, query_hostapis=lambda: [{'name': 'MME'}, {'name': 'Windows WASAPI'}],
                                    default=SimpleNamespace(device=(0, 0)), PortAudioError=RuntimeError,
                                    check_input_settings=check, check_output_settings=check)
        self.assertEqual(engine.audio_device('input', 16000)[:2], (1, 48000))
        self.assertEqual(engine.audio_device('output', 22050)[:2], (2, 48000))
        devices[:] = devices[:1]
        engine.sd.check_input_settings = lambda **args: None
        self.assertEqual(engine.audio_device('input', 16000)[:2], (0, 16000))

    def test_speech_writes_complete_stereo_clips_at_the_output_clock(self):
        from contextlib import contextmanager
        import numpy as np
        engine = assistant.Engines.__new__(assistant.Engines)
        engine.np = np
        engine.audio_device = lambda direction, rate: (1, 48000, 'EMEET')
        writes = []
        @contextmanager
        def stream(**params):
            self.assertEqual((params['samplerate'], params['channels']), (48000, 2))
            yield SimpleNamespace(write=lambda pcm: writes.append(np.frombuffer(pcm, np.int16).reshape(-1, 2)))
        engine.sd = SimpleNamespace(RawOutputStream=stream, query_devices=lambda index: {'max_output_channels': 2},
                                    check_output_settings=lambda **params: None, PortAudioError=RuntimeError)
        tone = np.rint(3000 * np.sin(np.arange(2400) * 2 * np.pi * 500 / 24000)).astype(np.int16)
        engine.play_speech([(tone.tobytes(), 24000)] * 2, lambda **event: None)
        self.assertEqual([len(clip) for clip in writes], [4800, 4800])
        self.assertTrue(np.array_equal(writes[0][:, 0], writes[0][:, 1]))
        spectrum = np.abs(np.fft.rfft(writes[0][:, 0]))
        self.assertEqual(spectrum.argmax() * 48000 / len(writes[0]), 500)

    def test_wake_confidence_never_changes_command_confidence(self):
        class Model:
            def transcribe(self, *args, **kwargs):
                words = [SimpleNamespace(word=word, probability=p) for word, p in [('Hey', .99), (' Jarvis,', .99), (' open', .60), (' calendar.', .60)]]
                return [SimpleNamespace(text='Hey Jarvis, open calendar.', no_speech_prob=.01, words=words)], None
        result = assistant.Engines.decode(Model(), None, True)
        self.assertEqual(result['transcript'], 'open calendar.')
        self.assertAlmostEqual(result['confidence'], .60)

    def test_wake_prefix_does_not_remove_request(self):
        self.assertEqual(assistant.clean_transcript('Hey Jarvis, open calendar.', True), 'open calendar.')
        self.assertEqual(assistant.clean_transcript('Jarvis!', True), '')
        self.assertEqual(assistant.clean_transcript('What is Jarvis?', True), 'What is Jarvis?')
        self.assertEqual(assistant.clean_transcript('Hey Jarvis, open calendar.', False), 'Hey Jarvis, open calendar.')

    @unittest.skipUnless(importlib.util.find_spec('piper'), 'Requires the bundled speech runtime')
    def test_both_kokoro_accents_exist_in_the_bundled_phonemizer(self):
        from kokoro_voice import VOICES
        from piper.phonemize_espeak import EspeakPhonemizer
        phonemizer = EspeakPhonemizer()
        for _, accent in VOICES.values():
            self.assertTrue(phonemizer.phonemize(accent, "Ready when you are.")[0])

    def test_kokoro_options_and_upgraded_recognizer(self):
        self.assertEqual(assistant.validate_request(dict(id=1, action='speak', text='Hi', voice='heart'))['voice'], 'heart')
        with self.assertRaises(ValueError):
            assistant.validate_request(dict(id=1, action='speak', text='Hi', voice='../other'))
        with tempfile.TemporaryDirectory() as temp:
            engine = assistant.Engines.__new__(assistant.Engines)
            engine.runtime = pathlib.Path(temp)
            engine.voice_overlay = None
            self.assertEqual(engine.recognition_path(), engine.runtime / 'stt')
            enhanced = engine.enhanced_root() / 'small.en'
            enhanced.mkdir(parents=True)
            (enhanced / 'READY').touch()
            self.assertEqual(engine.recognition_path(), enhanced)

    def test_borderline_wake_requires_independent_words(self):
        seen = []
        def confirm(frames):
            seen.append(frames)
            return True
        gate = assistant.WakeGate(SimpleNamespace(verify_wake=confirm))
        results = [gate.accept(score, [b'frame']) for score in [.01, .22, .27, .17, .03, .01]]
        self.assertEqual(results, [False, False, False, False, False, True])
        self.assertEqual(seen, [[b'frame']])
        gate = assistant.WakeGate(SimpleNamespace(verify_wake=lambda frames: False))
        self.assertFalse(any(gate.accept(.95, []) for _ in range(20)))

    def test_wake_test_cannot_accept_text_or_paths(self):
        self.assertEqual(assistant.validate_request(dict(id=1, action='test-wake', chime=False))['action'], 'test-wake')
        for extra in [dict(text='turn off the lights'), dict(path='audio.wav'), dict(chime=1)]:
            with self.assertRaises(ValueError):
                assistant.validate_request(dict(id=1, action='test-wake', **extra))

    def test_non_speech_is_not_a_command(self):
        self.assertEqual(assistant.clean_transcript('[Music]', False), '')
        self.assertEqual(assistant.clean_transcript('(silence)', False), '')

    def test_silence_does_not_end_capture_before_command(self):
        endpoint = assistant.Endpoint()
        for _ in range(35):
            self.assertFalse(endpoint.push(False))
        for _ in range(6):
            self.assertFalse(endpoint.push(True))
        for _ in range(16):
            self.assertFalse(endpoint.push(False))
        self.assertTrue(endpoint.push(False))
        self.assertTrue(endpoint.heard)

    def test_silence_and_long_speech_are_bounded(self):
        quiet = assistant.Endpoint()
        for _ in range(80):
            if quiet.push(False):
                break
        self.assertFalse(quiet.heard)
        self.assertLessEqual(quiet.elapsed, 5.1)
        speaking = assistant.Endpoint()
        for _ in range(240):
            if speaking.push(True):
                break
        self.assertTrue(18 <= speaking.elapsed <= 18.1)

    def test_request_cannot_inject_paths_or_unknown_actions(self):
        for request in [dict(id=1, action='shell'), dict(id=1, action='listen', audioPath='anything'), dict(id=True, action='listen'), dict(id=1, action='play', pcm='AA=='), dict(id=1, action='speak', text='Hello', natural='yes'), dict(id=2,action='speak',text='')]:
            with self.assertRaises(ValueError):
                assistant.validate_request(request)
        self.assertEqual(assistant.validate_request(dict(id=2,action='speak',text='Ready.'))['text'], 'Ready.')


if __name__ == '__main__':
    unittest.main()
