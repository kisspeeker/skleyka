import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from edit import ff


class TestVideo(unittest.TestCase):
    def test_full_video_packet_copy(self):
        from edit import copy_full_video
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder/'clips').mkdir()
            src = folder/'source.mov'
            ff('-f','lavfi','-i','testsrc2=s=64x64:d=1','-f','lavfi','-i','sine=d=1',
               '-c:v','libx264','-c:a','aac',src)
            preview,_,_ = copy_full_video(src,folder,1)
            for track in ('0:a','0:v'):
                args = ['-map',track,'-c','copy','-f','md5','-']
                for target in (preview,folder/'clips'/'001.mp4'):
                    self.assertEqual(ff('-i',src,*args),ff('-i',target,*args))
