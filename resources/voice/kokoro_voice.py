"""Kokoro v1 ONNX inference using the phonemizer and CPU runtime shipped with WallTouch."""
import json
from pathlib import Path

VOICES = {'british': ('bm_george', 'en-gb-x-rp'), 'george': ('bm_george', 'en-gb-x-rp'), 'heart': ('af_heart', 'en-us')}
# Kokoro's English vocabulary represents diphthongs and affricates with single tokens.
PHONES = (('aɪ', 'I'), ('aʊ', 'W'), ('eɪ', 'A'), ('ɔɪ', 'Y'), ('əʊ', 'Q'), ('oʊ', 'O'),
          ('dʒ', 'ʤ'), ('tʃ', 'ʧ'), ('ɚ', 'əɹ'), ('ɝ', 'ɜɹ'), ('ɐ', 'ə'), ('r', 'ɹ'), ('x', 'k'))


class KokoroVoice:
    def __init__(self, directory):
        import numpy as np
        import onnxruntime as ort
        from piper.phonemize_espeak import EspeakPhonemizer
        self.np = np
        self.root = Path(directory)
        self.phonemizer = EspeakPhonemizer()
        self.vocab = json.loads((self.root / 'tokenizer.json').read_text(encoding='utf8'))['model']['vocab']
        options = ort.SessionOptions()
        options.intra_op_num_threads = 3
        options.inter_op_num_threads = 1
        options.add_session_config_entry('session.intra_op.allow_spinning', '0')
        self.session = ort.InferenceSession(str(self.root / 'onnx/model_quantized.onnx'), options, providers=['CPUExecutionProvider'])
        self.styles = {}

    def token_groups(self, text, language):
        group = []
        space = self.vocab[' ']
        for sentence in self.phonemizer.phonemize(language, text):
            phones = ''.join(sentence).replace('\u0361', '').replace('\u200d', '')
            for source, target in PHONES:
                phones = phones.replace(source, target)
            if language == 'en-us':
                phones = phones.replace('ː', '')
            ids = [self.vocab[p] for p in phones if p in self.vocab]
            while ids:
                stop = min(len(ids), 500)
                if stop < len(ids):
                    # Prefer phrase or word boundaries for long spoken answers.
                    for symbol in (',', ';', ' '):
                        offsets = [i + 1 for i in range(190, stop) if ids[i] == self.vocab.get(symbol)]
                        if offsets:
                            stop = offsets[-1]
                            break
                phrase, ids = ids[:stop], ids[stop:]
                if group and len(group) + 1 + len(phrase) > 150:
                    yield group
                    group = []
                if group:
                    group.append(space)
                group.extend(phrase)
        if group:
            yield group

    def synthesize(self, text, voice):
        np = self.np
        name, language = VOICES[voice]
        def style_file(speaker):
            return np.fromfile(self.root / 'voices' / (speaker + '.bin'), dtype='<f4').reshape(-1, 1, 256)
        if voice not in self.styles:
            styles = style_file(name)
            if voice == 'british':
                # Keep the British pronunciation and male base, with a lighter vocal register.
                styles = .72 * styles + .28 * style_file('af_heart')
            self.styles[voice] = styles
        styles = self.styles[voice]
        for ids in self.token_groups(text, language):
            inputs = {'input_ids': np.array([[0, *ids, 0]], dtype=np.int64),
                      'style': styles[min(len(ids), len(styles)-1)], 'speed': np.array([1.03 if voice == 'british' else 1.0], dtype=np.float32)}
            wave = self.session.run(None, inputs)[0].reshape(-1)
            if not wave.size or not np.isfinite(wave).all():
                raise RuntimeError('Kokoro generated invalid speech. Run enhanced voice setup again.')
            yield np.rint(np.clip(wave, -1, 1) * 32767).astype(np.int16).tobytes(), 24000
