"""Download fixed revisions once, verify every file, and load each engine before enabling it."""
import argparse
import hashlib
import os
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))

os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY', '1')
from filelock import FileLock
from huggingface_hub import get_hf_file_metadata, hf_hub_download, hf_hub_url

PACKS = (
    ('kokoro', 'onnx-community/Kokoro-82M-v1.0-ONNX', '1939ad2a8e416c0acfeecc08a694d14ef25f2231',
     ('onnx/model_quantized.onnx', 'tokenizer.json', 'voices/bm_george.bin', 'voices/af_heart.bin')),
    ('small.en', 'Systran/faster-whisper-small.en', 'd1d751a5f8271d482d14ca55d9e2deeebbae577f',
     ('config.json', 'model.bin', 'tokenizer.json', 'vocabulary.txt')),
)


def verify(path, size, etag):
    if size is None or path.stat().st_size != size:
        raise ValueError('Incomplete download: ' + path.name)
    if len(etag) == 64:
        digest = hashlib.sha256()
    elif len(etag) == 40:
        digest = hashlib.sha1(('blob ' + str(size) + '\0').encode())
    else:
        raise ValueError('Missing model checksum: ' + path.name)
    with path.open('rb') as handle:
        while data := handle.read(1024 * 1024):
            digest.update(data)
    if digest.hexdigest() != etag:
        raise ValueError('Checksum mismatch: ' + path.name)


def smoke(name, folder):
    if name == 'kokoro':
        from kokoro_voice import KokoroVoice
        import numpy as np
        voice = KokoroVoice(folder)
        for speaker in ('british', 'george', 'heart'):
            chunks = list(voice.synthesize("I'm ready.", speaker))
            if not any(len(pcm) > 2000 and np.frombuffer(pcm, np.int16).any() for pcm, _ in chunks):
                raise RuntimeError('Kokoro did not produce audible speech.')
    else:
        from faster_whisper import WhisperModel
        WhisperModel(str(folder), device='cpu', compute_type='int8', cpu_threads=3, local_files_only=True)


def setup(root):
    root.mkdir(parents=True, exist_ok=True)
    with FileLock(str(root / 'install.lock'), timeout=10):
        for name, repo, revision, files in PACKS:
            folder = root / name
            folder.mkdir(exist_ok=True)
            ready = folder / 'READY'
            if ready.is_file() and ready.read_text().strip() == revision and all((folder / f).is_file() for f in files):
                try:
                    smoke(name, folder)
                    continue
                except (OSError, ValueError, RuntimeError):
                    pass
            ready.unlink(missing_ok=True)
            for filename in files:
                print('Downloading and checking', name, filename, flush=True)
                url = hf_hub_url(repo, filename, revision=revision)
                metadata = get_hf_file_metadata(url, token=False)
                if metadata.commit_hash != revision or not metadata.etag:
                    raise ValueError('Unexpected model revision: ' + filename)
                for retry in (False, True):
                    path = Path(hf_hub_download(repo, filename, revision=revision, local_dir=folder,
                                                token=False, force_download=retry))
                    try:
                        verify(path, metadata.size, metadata.etag)
                        break
                    except ValueError:
                        if retry:
                            raise
            print('Testing', name, 'on this PC.', flush=True)
            smoke(name, folder)
            marker = folder / 'READY.tmp'
            marker.write_text(revision)
            marker.replace(ready)
            print(name, 'ready.', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('root', type=Path)
    try:
        setup(parser.parse_args().root)
    except Exception as error:
        raise SystemExit('Enhanced voice setup could not finish: ' + str(error))
