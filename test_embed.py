import shutil
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from edit import embed_captions, ff


class TestEmbed(unittest.TestCase):
    def test_crossing_and_silent_clip(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder/'clips').mkdir()
            a,b,c = [folder/'clips'/f'{n:03}.mp4' for n in range(1,4)]
            ff('-f','lavfi','-i','color=s=64x64:d=1','-f','lavfi','-i','anullsrc',
               '-t',1,'-c:v','libx264','-c:a','aac',a)
            shutil.copy(a,b)
            shutil.copy(a,c)
            shutil.copy(a,folder/'preview.mp4')
            (folder/'captions.srt').write_text('1\n00:00:00,750 --> 00:00:01,250\nHallo\n')
            cues = [(750,1250,'Привет\nHallo'), (1500,2000,'Ende')]
            self.assertEqual(embed_captions(folder,[1,1,1],cues,'de'),2)
            for clip, interval in [(a,'00:00:00,750 --> 00:00:01,000'),
                                   (b,'00:00:00,000 --> 00:00:00,250')]:
                text = ff('-i',clip,'-map','0:s','-f','srt','-').decode().replace('\r','')
                self.assertIn(interval+'\nПривет\nHallo',text)
                self.assertEqual('Ende' in text,clip==b)
                for track in ('0:a','0:v'):
                    args = ['-map',track,'-c','copy','-f','md5','-']
                    self.assertEqual(ff('-i',clip,*args),ff('-i',c,*args))

    def test_full_video_packet_copy(self):
        from edit import copy_full_video
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder/'clips').mkdir()
            src = folder/'source.mov'
            ff('-f','lavfi','-i','testsrc2=s=64x64:d=1','-f','lavfi','-i','sine=d=1',
               '-c:v','libx264','-c:a','aac',src)
            preview,_,lengths = copy_full_video(src,folder,1)
            (folder/'captions.srt').write_text('1\n00:00:00,000 --> 00:00:00,800\nHallo\n')
            embed_captions(folder,lengths,[(0,800,'Hallo')],'de')
            for track in ('0:a','0:v'):
                args = ['-map',track,'-c','copy','-f','md5','-']
                for target in (preview,folder/'clips'/'001.mp4'):
                    self.assertEqual(ff('-i',src,*args),ff('-i',target,*args))
            self.assertIn(b'Hallo',ff('-i',preview,'-map','0:s','-f','srt','-'))
