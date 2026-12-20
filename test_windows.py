"""Window boundaries must not add cuts or duplicate words."""
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import edit
from faster_whisper.transcribe import Word

class LongAudio(unittest.TestCase):
    def test_overlap_stays_on_one_timeline(self):
        audio=np.zeros(305*edit.RATE,dtype=np.float32)
        windows=list(edit.windows(audio))
        self.assertGreater(len(windows),2)
        self.assertEqual(windows[0][0],0)
        self.assertEqual(windows[-1][1],len(audio))
        for a,b in zip(windows,windows[1:]):
            self.assertEqual(a[1],b[0])
            self.assertLess(b[2],a[1])
        boundary=windows[0][1]/edit.RATE
        def decode(chunk,**kwargs):
            _,_,offset,_=windows.pop(0)
            words=[]
            for name,t in [('first',boundary-.4),('second',boundary+.4)]:
                at=t-offset/edit.RATE
                if 0<=at<len(chunk)/edit.RATE:
                    words.append(Word(start=at,end=at+.1,word=name,probability=1.0))
            return [SimpleNamespace(words=words)],SimpleNamespace(language='en')
        result,lang=edit.transcribe(SimpleNamespace(transcribe=decode),audio)
        self.assertEqual(lang,'en')
        self.assertEqual([w.word for w in result],['first','second'])
        self.assertAlmostEqual(result[1].start,boundary+.4)

    def test_voice_spans_touch_at_boundaries(self):
        audio=np.zeros(305*edit.RATE,dtype=np.float32)
        with patch.object(edit,'get_speech_timestamps',lambda x,_:[dict(start=0,end=len(x))]):
            spans=list(edit.speech_intervals(audio))
        self.assertEqual(spans[0][0],0)
        self.assertEqual(spans[-1][1],305)
        for a,b in zip(spans,spans[1:]):
            self.assertEqual(a[1],b[0])
