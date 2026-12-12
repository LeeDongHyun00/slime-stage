"""Import a JSON list of authorized local files or direct HTTPS MP4 downloads."""

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
import time
from http.client import HTTPException
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

from import_scene import install, validate

MAX_BYTES = 256 * 1024 * 1024


class DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError('Please supply the final HTTPS download URL without redirects.')


def download(url, path):
    address = urlsplit(url)
    if (address.scheme != 'https' or not address.hostname or address.username is not None
            or address.fragment):
        raise ValueError('Use a direct HTTPS URL without user credentials or fragment.')
    deadline = time.monotonic() + 120
    with build_opener(DirectOnly).open(url, timeout=15) as response:
        expected = response.headers.get('Content-Length')
        if expected is not None and (not expected.isdecimal() or int(expected) > MAX_BYTES):
            raise ValueError('Missing valid size or source is larger than 256 MiB.')
        size = 0
        with path.open('xb') as dest:
            while chunk := response.read(128 * 1024):
                size += len(chunk)
                if size > MAX_BYTES:
                    raise ValueError('Source is larger than 256 MiB.')
                if time.monotonic() > deadline:
                    raise TimeoutError()
                dest.write(chunk)
        if not size or (expected is not None and size != int(expected)):
            raise ValueError('Empty or truncated video download.')


def import_item(row, base):
    key, start, end = row['id'], row['start'], row['end']
    if not validate(key, start, end):
        return False
    source, checksum = row['source'], row.get('sha256')
    if not isinstance(source, str) or not source.strip():
        raise ValueError('Expected a source path or URL.')
    if checksum is not None and (not isinstance(checksum, str)
                                 or not re.fullmatch('[0-9a-fA-F]{64}', checksum)):
        raise ValueError('Invalid SHA-256 format.')
    with tempfile.TemporaryDirectory() as work:
        if urlsplit(source).scheme or source.startswith('//'):
            path = Path(work) / 'source.mp4'
            download(source, path)
        else:
            path = base / source
        if not path.is_file():
            raise ValueError('Source file is missing.')
        if checksum:
            with path.open('rb') as f:
                if hashlib.file_digest(f, 'sha256').hexdigest() != checksum.lower():
                    raise ValueError('SHA-256 mismatch.')
        install(key, path, start, end, mp4=True)
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest', type=Path, help='JSON array, format in art/IMPORT.md')
    args = parser.parse_args()
    try:
        rows = json.loads(args.manifest.read_text(encoding='utf-8'))
    except (OSError, ValueError) as exc:
        parser.error(f'Cannot read manifest ({type(exc).__name__}).')
    if not isinstance(rows, list) or not 1 <= len(rows) <= 90:
        parser.error('Expected a JSON array of 1 to 90 items.')
    added = skipped = failed = 0
    for number, row in enumerate(rows, 1):
        label = f'[{number}/{len(rows)}]'
        try:
            if not isinstance(row, dict):
                raise ValueError('Expected an object.')
            if re.fullmatch(r'(anime|movie|drama)-[0-9]{2}', str(row.get('id'))):
                label += ' ' + row['id']
            if import_item(row, args.manifest.parent):
                print(label, 'added', flush=True)
                added += 1
            else:
                print(label, 'skipped (already installed)', flush=True)
                skipped += 1
        except (KeyError, ValueError, TypeError, OverflowError, HTTPException, OSError,
                subprocess.SubprocessError) as exc:
            # Avoid printing source links or signed URL query parameters in job logs.
            message = str(exc) if isinstance(exc, (KeyError, ValueError)) else type(exc).__name__
            print(label, 'failed:', message, flush=True)
            failed += 1
    print(f'Added {added}, skipped {skipped}, failed {failed}.')
    return int(bool(failed))


if __name__ == '__main__':
    raise SystemExit(main())
