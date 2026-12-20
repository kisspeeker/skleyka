"""Regression checks for the SRT shared by preview and export."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from edit import CaptionWord, LINE_LIMIT, captions


def screens(parts, joins=()):
    words = [CaptionWord(part, i*.25, i*.25+.2) for i, part in enumerate(parts)]
    with TemporaryDirectory() as folder:
        path = Path(folder)/'test.srt'
        captions(words, len(words)*.25, path, np.zeros(16000), joins)
        return ['\n'.join(block.splitlines()[2:])
                for block in path.read_text(encoding='utf8').strip().split('\n\n')]


class TestCaptions(unittest.TestCase):
    def test_sentence_endings(self):
        self.assertEqual(screens([' Он', ' сказал', ' «Привет.»', ' Да?', ' Да!', ' Ну...', ' 3.14.']),
                         ['Он сказал «Привет»', 'Да?', 'Да!', 'Ну…', '3.14'])

    def test_preposition(self):
        self.assertEqual(screens('Переносим эту фразу на новую строку.'.split()),
                         ['Переносим эту фразу\nна новую строку'])

    def test_pieces_and_join(self):
        self.assertEqual(screens([' Кое', '-то', ' сде', 'лал', ' ролик', '.'], [0.95]),
                         ['Кое-то сделал', 'ролик'])

    def test_long_speech(self):
        words = ('Этот текст нужно перенести на несколько экранов без потери слов '
                 'и без разрыва слов через дефис где-нибудь в середине строки').split()
        words.insert(5, 'Я'*(LINE_LIMIT+1))
        blocks = screens([' '+word for word in words])
        self.assertEqual(' '.join(blocks).split(), words)
        self.assertIn(words[5], blocks)
        for block in blocks:
            self.assertLessEqual(len(block.splitlines()), 2)
            for line in block.splitlines():
                self.assertTrue(len(line) <= LINE_LIMIT or line == words[5])

class TestMixedSpeech(unittest.TestCase):
    def test_german_context(self):
        from edit import german_hints, german_examples
        def words(text):
            return [CaptionWord(' '+x,i*.2,i*.2+.19) for i,x in enumerate(text.split())]
        self.assertIsNone(german_hints(words('Сегодня утром мы были в парке.')))
        self.assertIsNone(german_hints(words('Русский язык')))
        seq=words('По-немецки «Гутен Морген», «Цу» плюс «Датив».')
        self.assertIn('Morgen', german_hints(seq))
        out=list(german_examples(seq))
        self.assertEqual(' '.join(w.word for w in out),'По-немецки «Guten Morgen», «zu + Dativ».')
        self.assertEqual([(w.start,w.end) for w in out],[(w.start,w.end) for w in seq])
        self.assertEqual(list(german_examples(words('Нахождение')))[0].word,'Нахождение')


class TestQuoteWrapping(unittest.TestCase):
    def test_long_example_has_own_screen(self):
        blocks = screens([' «nachdeutschland»', ' «nachwaisichnichtwasgeogen', ' »'])
        self.assertEqual(len(blocks), 2)
        self.assertEqual(blocks[1], '«\u2060nachwaisichnichtwasgeogen\u2060»')

    def test_separate_quote_tokens_cannot_cross_a_join(self):
        for a,b in [('«','»'), ('„','“'), ('“','”'), ('"','"')]:
            with self.subTest(a=a):
                self.assertEqual(screens([' '+a, ' Hallo', ' '+b], [.25,.50]), [a+'Hallo'+b])

    def test_embedded_whitespace(self):
        self.assertEqual(screens([' « Привет »']), ['«Привет»'])
