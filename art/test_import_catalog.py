"""Run with python -B art/test_import_catalog.py. Never modify the live game catalog."""

import contextlib
import hashlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import import_catalog as catalog

REPO = Path(__file__).resolve().parents[1]
VIDEO = REPO / 'public/films/open-01.mp4'


class ImportTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.enterContext(contextlib.chdir(work.name))
        Path('src').mkdir()
        Path('public').mkdir()
        Path('src/durations.json').write_bytes((REPO / 'src/durations.json').read_bytes())
        Path('src/scenes.json').write_text('{}')
        self.row = dict(id='anime-01', start=0.1, end=1.8, source=str(VIDEO))

    def test_partial_success_preserves_registered_data(self):
        Path('inputs').mkdir()
        Path('inputs/input.mp4').write_bytes(VIDEO.read_bytes())
        sha = hashlib.sha256(VIDEO.read_bytes()).hexdigest()
        items = [
            dict(self.row, source='input.mp4', sha256=sha),
            dict(self.row, source='https://example.invalid/existing.mp4'),
            dict(self.row, id='movie-03', sha256='0' * 64),
            dict(self.row, id='drama-02', end=11),
            dict(self.row, id='drama-03', end=6),
            dict(self.row, id='anime-02', source='http://example.invalid/input.mp4'),
            dict(self.row, id='../../../bad'),
            dict(self.row, id='movie-30'),
        ]
        Path('inputs/list.json').write_text(json.dumps(items))
        result = subprocess.run(
            [sys.executable, '-B', REPO / 'art/import_catalog.py', 'inputs/list.json'],
            capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn('Added 2, skipped 1, failed 5.', result.stdout)
        self.assertEqual(json.loads(Path('src/scenes.json').read_text()),
                         {'anime-01': 1.7, 'movie-30': 1.7})
        self.assertEqual(sorted(p.name for p in Path('public/scenes').iterdir()),
                         ['anime-01.mp4', 'movie-30.mp4'])

    @patch('import_catalog.build_opener')
    def test_https_source(self, opener):
        response = io.BytesIO(VIDEO.read_bytes())
        response.headers = {'Content-Length': str(VIDEO.stat().st_size)}
        opener.return_value.open.return_value = response
        item = dict(self.row, source='https://example.org/demo.mp4')
        self.assertTrue(catalog.import_item(item, Path.cwd()))
        self.assertTrue(response.closed)
        self.assertEqual(json.loads(Path('src/scenes.json').read_text()), {'anime-01': 1.7})

    @patch('import_catalog.MAX_BYTES', 100)
    @patch('import_catalog.build_opener')
    def test_bad_downloads_never_reach_catalog(self, opener):
        for headers, content in [({}, b'a' * 101), ({'Content-Length': '50'}, b'ab'), ({}, b'')]:
            response = io.BytesIO(content)
            response.headers = headers
            opener.return_value.open.return_value = response
            with self.assertRaises(ValueError):
                catalog.import_item(dict(self.row, source='https://example.org/file'), Path.cwd())
            self.assertTrue(response.closed)
        self.assertEqual(Path('src/scenes.json').read_text(), '{}')
        self.assertFalse(Path('public/scenes').exists())


if __name__ == '__main__':
    unittest.main()
