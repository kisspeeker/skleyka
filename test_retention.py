import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import serve_park as server

class RetentionTest(unittest.TestCase):
    def test_archive_until_manual_deletion(self):
        with tempfile.TemporaryDirectory() as root, patch.object(server,'OUTBOX',Path(root)):
            token='a'*64
            folder=server.result_dir(token)
            folder.mkdir()
            (folder/'meta.json').write_text('{"size":3}')
            (folder/'result.zip').write_bytes(b'zip')
            os.utime(folder,(1,1))
            server.expire()
            server.api('/clear',token,b'')
            self.assertEqual(server.api('/status',token,b'')[0],200)
            self.assertEqual(server.api('/result',token,b'0'),(200,b'zip'))
            self.assertEqual(server.api('/delete','b'*64,b'')[0],404)
            self.assertEqual(server.api('/delete',token,b'')[0],200)
            self.assertFalse(folder.exists())

    def test_restart_cleans_only_interrupted_work(self):
        with tempfile.TemporaryDirectory() as root, patch.object(server,'OUTBOX',Path(root)):
            completed=server.result_dir('b'*64)
            completed.mkdir()
            archive=completed/'result.zip'
            archive.write_bytes(b'finished')
            key=Path(root)/'.vapid.pem'
            key.touch()
            unrelated=Path(root)/'splice-personal-data'
            unrelated.mkdir()
            link=Path(root)/'splice-98765432'
            link.symlink_to(completed)
            abandoned=[Path(root)/name for name in ('splice-12345678','packing-abc_def1')]
            for path in abandoned:
                path.mkdir()
                (path/'source.mov').touch()
            with server.claim_storage():
                self.assertFalse(any(path.exists() for path in abandoned))
                active=Path(root)/'splice-abcdefgh'
                active.mkdir()
                with self.assertRaises(BlockingIOError):
                    server.claim_storage()
                self.assertTrue(active.exists())
            self.assertEqual(archive.read_bytes(),b'finished')
            self.assertTrue(key.exists() and unrelated.is_dir() and link.is_symlink())
