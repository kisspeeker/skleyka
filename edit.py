"""Локальный черновой монтаж для CapCut. Python 3.11/3.12."""
import argparse
from bisect import bisect_left, bisect_right
from dataclasses import replace
from datetime import datetime
from difflib import SequenceMatcher
from fractions import Fraction
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from typing import NamedTuple

import numpy as np
from faster_whisper import WhisperModel
from faster_whisper.vad import VadOptions, get_speech_timestamps

ROOT = Path(__file__).resolve().parent
RATE = 16000


def run(*args, stdout=subprocess.PIPE):
    return subprocess.run(list(map(str, args)), check=True, stdout=stdout).stdout


def ff(*args, **kwargs):
    return run('ffmpeg', '-nostdin', '-v', 'error', '-xerror', *args, **kwargs)


def probe(path):
    meta = json.loads(run('ffprobe', '-v', 'error', '-show_streams',
                          '-show_format', '-of', 'json', path))
    def stream(kind):
        return next((s for s in meta['streams'] if s['codec_type'] == kind
                     and not s['disposition'].get('attached_pic')), None)
    v, a = stream('video'), stream('audio')
    if not v or not a:
        raise SystemExit('Нужны видео и аудиодорожка')
    return v, a, float(v.get('duration') or meta['format']['duration'])


def info(v):
    rot = next((s['rotation'] for s in v.get('side_data_list', [])
                if 'rotation' in s), int(v.get('tags', {}).get('rotate', 0)))
    size = (v['width'], v['height'])
    return size[::-1] if rot % 180 else size


def audio(path):
    raw = ff('-i', path, '-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0',
             '-ac', 1, '-ar', RATE, '-f', 'f32le', '-')
    return np.frombuffer(raw, dtype='<f4')


WINDOW = 150 * RATE


def mapped_audio(path, target, duration):
    """Decode once, stream to scratch storage, lazily page in PCM as needed."""
    ff('-i', path, '-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0',
       '-t', duration, '-ac', 1, '-ar', RATE, '-f', 'f32le', target)
    return np.memmap(target, mode='r', dtype='<f4')


def windows(samples):
    """Keep one timeline, preferring quiet boundaries with 1s context on both sides."""
    pos = 0
    while pos < len(samples):
        end = len(samples)
        if end-pos > WINDOW:
            end = pos + WINDOW
            search = min(100, WINDOW//(RATE//5)) * (RATE//10)
            quiet = samples[end-search:end].reshape(-1, RATE//10)
            energy = np.mean(quiet**2, axis=1)
            end -= (len(energy)-1-int(energy.argmin()))*(RATE//10) + RATE//20
        offset = max(pos-RATE, 0)
        yield pos, end, offset, samples[offset:end+RATE]
        pos = end


def speech_intervals(samples):
    vad = VadOptions(min_silence_duration_ms=160, speech_pad_ms=0)
    for lo, hi, offset, chunk in windows(samples):
        for span in get_speech_timestamps(chunk, vad):
            start = max(lo, offset+span['start'])
            end = min(hi, offset+span['end'])
            if start < end:
                yield start/RATE, end/RATE


def transcribe(model, samples, language=None, hints=None, progress=None):
    result, detected = [], {}
    for lo, hi, offset, chunk in windows(samples):
        if progress and len(samples)>WINDOW:
            progress(round(lo*100/len(samples)))
        segments, info = model.transcribe(chunk, task='transcribe', language=language,
                                         multilingual=language is None, hotwords=hints,
                                         word_timestamps=True, beam_size=3,
                                         condition_on_previous_text=False)
        for segment in segments:
            for w in segment.words or []:
                # Assign overlapping words to the window containing their midpoint.
                center = offset+(w.start+w.end)*RATE/2
                if not w.word.strip() or not lo <= center < hi:
                    continue
                start = max(lo/RATE, w.start+offset/RATE)
                end = min(hi/RATE, w.end+offset/RATE)
                result.append(replace(w, start=start, end=end))
                detected[info.language] = detected.get(info.language,0) + end-start
    return result, max(detected, key=detected.get, default=language)


def words(model, samples):
    return transcribe(model, samples)[0]


def pad_spans(intervals, duration, speed, pre, post):
    """Outer margins use output seconds. Inner margins are in source seconds."""
    last = len(intervals) - 1
    return [
        (max(0, start - (0.20 * speed if i == 0 else pre)),
         min(duration, end + (0.40 * speed if i == last else post)))
        for i, (start, end) in enumerate(intervals)
    ]


def plan(samples, speech, tokens, duration, pause, pad, notes, post=None, speed=1.0):
    if post is None: post = pad
    # 20 ms RMS. Protect audible events, including sounds missed by VAD.
    x = np.pad(samples, (0, -len(samples) % 320)).reshape(-1, 320)
    db = 10 * np.log10(np.mean(x*x, axis=1) + 1e-12)
    limit = np.clip(np.percentile(db, 10) + 7, -62, -48)
    active = db > limit
    protected = active.copy()
    for a, b in speech:
        protected[int(a*50):math.ceil(b*50)] = True
    for w in tokens:
        # ASR sometimes timestamps the first word at zero, far before speech.
        a, b = int(w.start*50), math.ceil(w.end*50)
        hits = np.flatnonzero(protected[a:b])
        if len(hits):
            protected[a+max(0,hits[0]-2):min(b,a+hits[-1]+3)] = True
        else:
            protected[a:b] = True
    for (_, a), (b, _) in zip([(0, 0)] + speech, speech + [(duration, duration)]):
        if b-a > .4:
            offset = int((a+.18)*50)
            hits = np.flatnonzero(active[offset:int((b-.18)*50)]) + offset
            if len(hits):
                for group in np.split(hits, np.flatnonzero(np.diff(hits)>5)+1):
                    left, right = group[0]/50, (group[-1]+1)/50
                    notes.append(f'{left:.2f}–{right:.2f} с: звук вне VAD сохранён, проверить')
    edges = np.flatnonzero(np.diff(np.r_[False, protected, False].astype(int)))
    result = []
    last = None
    for start, stop in edges.reshape(-1, 2)/50:
        if start >= duration:
            break
        if last is None or start-last > max(pause, pad+post):
            result.append([start, 0])
        result[-1][1] = min(duration, stop)
        last = stop
    return pad_spans(result, duration, speed, pad, post)


def copy_full_video(src, dest, duration, sound_path=None):
    """Remux uninterrupted footage, encoding only explicitly processed audio."""
    preview = dest/'preview.mp4'
    clip = dest/'clips'/'001.mp4'
    inputs = ['-i',src]
    if sound_path:
        inputs.extend(['-i',sound_path])
    audio = ['-c:a','copy'] if not sound_path else [
        '-c:a','aac','-b:a','192k','-af',f'apad,atrim=duration={duration}']
    ff(*inputs,'-map','0:V:0','-map','1:a:0' if sound_path else '0:a:0',
       '-c:v','copy',*audio,'-movflags','+faststart',preview)
    _, a, length = probe(preview)
    if abs(length-duration)>.01 or abs(float(a['duration'])-length)>.025:
        raise RuntimeError('Сдвиг звука при копировании')
    ff('-i',preview,'-f','null','-')
    # Embedding subtitles later replaces the clip via an atomic rename.
    try:
        clip.hardlink_to(preview)
    except OSError:
        shutil.copyfile(preview,clip)
    return preview,length,[length]


def render(src, dest, spans, speed, fps, sound_path=None):
    # Concatenate video packets and decoded PCM separately to avoid AAC priming at joins.
    durations = []
    total_frames = total_samples = 0
    with TemporaryDirectory(dir=dest) as tmp:
        pcm, manifest = Path(tmp)/'audio.pcm', Path(tmp)/'list.txt'
        with pcm.open('wb') as sound, manifest.open('w', encoding='utf8') as listing:
            for i, (start, end) in enumerate(spans, 1):
                digits = max(3,len(str(len(spans))))
                clip = dest/'clips'/f'{i:0{digits}d}.mp4'
                n = max(1, round((end-start)/speed*float(fps)))
                d = float(n/fps)
                total_frames += n
                count = round(total_frames*48000/fps)-total_samples
                total_samples += count
                vf = (f'settb=AVTB,setpts=(PTS-STARTPTS)/{speed},fps={fps},'
                      f'tpad=stop_mode=clone:stop_duration=1,trim=end_frame={n}')
                af = (f'aresample=48000:async=1:first_pts=0,atempo={speed},'
                      f'apad,atrim=end_sample={count},asetpts=N/SR/TB')
                inputs = ['-ss', start, '-t', end-start, '-i', src]
                if sound_path:
                    inputs.extend(['-ss', start, '-t', end-start, '-i', sound_path])
                ff(*inputs, '-map', '0:V:0',
                   '-map', '1:a:0' if sound_path else '0:a:0', '-vf', vf, '-af', af, '-c:v', 'libx264',
                   '-crf', 14, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', 2,
                   '-b:a', '192k', '-movflags', '+faststart', clip)
                v, a, actual = probe(clip)
                if abs(actual-d) > .002 or abs(float(a['duration'])-d) > .025:
                    raise RuntimeError(f'Ошибка длительности {clip}')
                durations.append(d)
                listing.write(f"file '../clips/{clip.name}'\nduration {d:.9f}\n")
                ff('-i', clip, '-map', '0:v', '-f', 'null', '-',
                   '-map', '0:a', '-af', f'apad,atrim=end_sample={count}',
                   '-f', 's16le', '-', stdout=sound)
        if abs(pcm.stat().st_size/192000 - sum(durations)) > .01:
            raise RuntimeError('Сдвиг аудио при склейке')
        preview = dest/'preview.mp4'
        ff('-copyts', '-f', 'concat', '-safe', 0, '-i', manifest, '-f', 's16le', '-ar', 48000,
           '-ac', 2, '-i', pcm, '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
           '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', preview)
    v, a, d = probe(preview)
    if abs(d-sum(durations)) > .01 or abs(float(a['duration'])-d) > .025:
        raise RuntimeError('Проверка длительности preview не пройдена')
    ff('-i', preview, '-f', 'null', '-')
    return preview, d, durations


def missing(before, after):
    def norm(seq):
        return [re.sub(r'\W+', '', w.word.casefold()) for w in seq]
    matcher = SequenceMatcher(None, norm(before), norm(after), autojunk=False)
    return [w for tag,i,j,_,_ in matcher.get_opcodes()
            if tag in ('delete','replace') for w in before[i:j]]


def stamp(ms):
    h, r = divmod(ms, 3600000)
    m, r = divmod(r, 60000)
    return f'{h:02}:{m:02}:{r//1000:02},{r%1000:03}'


class CaptionWord(NamedTuple):
    word: str
    start: float
    end: float


LINE_LIMIT = 32
CONNECTORS = set(('в во к ко у о об обо с со по за на от до из из-за для при без под над '
                  'перед через про между и а но или что как чтобы не ни это '
                  'a an the to and or of in for with der die das ein eine und mit zu').split())
SENTENCE_END = re.compile(r'[.?!…][»”")\]]*$')


def caption_words(seq):
    # Whisper may split a single word into several timestamped pieces.
    spaced = any(w.word[:1].isspace() for w in seq)
    result = []
    for w in seq:
        part = ' '.join(w.word.split())
        if not part:
            continue
        if result and ((spaced and not w.word[0].isspace()
                        and w.start-result[-1].end <= .45
                        and not SENTENCE_END.search(result[-1].word))
                       or part[0] in ',.!?…:;»”)]‑' or (part.startswith('-') and len(part)>1)
                       or result[-1].word.endswith(('«', '“', '(', '[', '‑', '-'))):
            prev = result[-1]
            result[-1] = CaptionWord(prev.word+part, prev.start, w.end)
        else:
            result.append(CaptionWord(part, w.start, w.end))
    return result


# German examples in Russian lessons are often decoded phonetically.
# Only use these hints in a bilingual context. Never transliterate arbitrary names.
GERMAN_TERMS = {
    'аккузатив': 'Akkusativ', 'акузатив': 'Akkusativ', 'датив': 'Dativ',
    'номинатив': 'Nominativ', 'генитив': 'Genitiv',
    'гутен морген': 'Guten Morgen', 'гутен таг': 'Guten Tag',
    'ауф видерзеен': 'auf Wiedersehen', 'филен данк': 'vielen Dank',
    'данке шён': 'danke schön', 'их бин': 'ich bin', 'их хабе': 'ich habe',
    'нах хаузе': 'nach Hause', 'нах хауза': 'nach Hause',
    'цу хаузе': 'zu Hause', 'цу хауза': 'zu Hause',
    'цур банк': 'zur Bank', 'цу а банк': 'zur Bank',
    'цур пост': 'zur Post', 'ин ден парк': 'in den Park',
    'ин айн андерес ланд': 'in ein anderes Land',
    'ин айне нойе штадт': 'in eine neue Stadt',
    'ин айна ное штадт': 'in eine neue Stadt',
    'ин айнен нойен орт': 'in einen neuen Ort',
}
for place, spelling in {
    'кёльн':'Köln', 'кельн':'Köln', 'берлин':'Berlin', 'мюнхен':'München',
    'гамбург':'Hamburg', 'вин':'Wien', 'дойчланд':'Deutschland',
    'тойчланд':'Deutschland', 'дойчлянд':'Deutschland', 'франкфурт':'Frankfurt',
}.items():
    GERMAN_TERMS['нах '+place] = 'nach '+spelling
for prep, spelling in {'ин':'in', 'цу':'zu', 'мит':'mit', 'фюр':'für',
                       'ауф':'auf','нах':'nach','бай':'bei','фон':'von'}.items():
    for case, name in {'акузатив':'Akkusativ','аккузатив':'Akkusativ',
                       'акузов':'Akkusativ','датив':'Dativ','датьев':'Dativ',
                       'дачев':'Dativ','плюздачев':'Dativ'}.items():
        phrase = prep + (' ' if case.startswith('плюз') else ' плюс ') + case
        GERMAN_TERMS[phrase] = spelling+' + '+name
for verb, spelling in {'флигн':'fliegen','флиген':'fliegen','фарен':'fahren'}.items():
    GERMAN_TERMS['ин айн андерес ланд '+verb] = 'in ein anderes Land '+spelling


def german_context(seq):
    text = ' '.join(w.word for w in seq).casefold()
    if not re.search('[а-яё]', text):
        return False
    markers = set(re.findall(
        r'\b(?:дойчланд|тойчланд|дойч|акк?узатив|датив|гутен|хаузе|хауза|штадт|'
        r'akkusativ|dativ|deutsch|deutschland|guten|nach|hause|шпрехен)\b', text))
    return bool(re.search(r'\bнемецк\w*|по-немецки', text) or len(markers)>=2
                or re.search(r'\b(?:гутен[ -]морген|нах[ -]хаузе|их[ -]бин)\b',text))


def german_examples(seq):
    words = caption_words(seq)
    i = 0
    while i < len(words):
        # Longest match wins. Keep quotes and punctuation outside the replacement.
        for end in range(min(len(words), i+5), i, -1):
            span = words[i:end]
            if any(b.start-a.end>.45 for a,b in zip(span,span[1:])):
                continue
            raw = ' '.join(w.word for w in span)
            raw = re.sub(r'[»”"] +плюс +[«“"]',' плюс ',raw,flags=re.I)
            match = re.fullmatch(r'([«“"(]*)([а-яёА-ЯЁ ‑-]+)([»”"),.!?…:;]*)',raw)
            if not match:
                continue
            key = re.sub('[ ‑-]+',' ',match[2].casefold())
            replacement = GERMAN_TERMS.get(key)
            if key=='нах' and match[1] and match[3].startswith(('»','”','"')):
                replacement = 'nach'
            if not replacement:
                continue
            parts = (match[1]+replacement+match[3]).split()
            if len(parts)==len(span):
                yield from (CaptionWord(part,w.start,w.end) for part,w in zip(parts,span))
            else:
                yield CaptionWord(' '.join(parts),span[0].start,span[-1].end)
            i = end
            break
        else:
            yield words[i]
            i += 1


def german_hints(seq, force=False):
    if not force and not german_context(seq):
        return None
    terms = dict.fromkeys(term for w in german_examples(seq)
                          for term in re.findall(r'[A-Za-zÄÖÜäöüß]+',w.word)
                          if term in GERMAN_VOCAB)
    if force:
        return 'По-немецки «Guten Morgen», «nach Hause», «Danke», «ich bin», «in», «zu», «Akkusativ», «Dativ». ' + ' '.join(terms)
    return ' '.join(terms) or 'Русский и немецкий язык. Deutsch, deutsche Wörter und Sätze.'


GERMAN_VOCAB = set(' '.join(GERMAN_TERMS.values()).split())


def caption_lines(group):
    text = ' '.join(w.word for w in group)
    text = re.sub(r'\.{3,}(?=[»”")\]]*$)', '…', text)
    text = re.sub(r'(?<!\.)\.(?=[»”")\]]*$)', '', text)
    if len(text) <= LINE_LIMIT or len(group) == 1:
        return text
    choices = []
    for match in re.finditer(' ', text):
        left, right = text[:match.start()], text[match.end():]
        if max(len(left), len(right)) > LINE_LIMIT:
            continue
        cost = abs(len(left)-len(right))
        if left.split()[-1].casefold() in CONNECTORS or left.endswith(('—', '–')):
            cost += 24
        if left.endswith((',', ':', ';')):
            cost -= 10
        choices.append((cost, left+'\n'+right))
    return min(choices)[1] if choices else None


def caption_groups(seq, joins, mixed=False):
    group = []
    last_center = -1
    for w in (german_examples(seq) if mixed else caption_words(seq)):
        center = (w.start+w.end)/2
        crossed = bisect_right(joins,last_center) != bisect_right(joins,center)
        last_center = center
        if group and (crossed or w.start-group[-1].end > .45
                      or SENTENCE_END.search(group[-1].word)):
            yield group
            group = []
        if group and (w.end-group[0].start > 4 or caption_lines(group+[w]) is None):
            # Carry a short preposition over to the following screen if it fits.
            split = len(group)
            if (split > 1 and group[-1].word.casefold() in CONNECTORS
                    and w.end-group[-1].start <= 4 and caption_lines([group[-1], w])):
                split -= 1
            yield group[:split]
            group = group[split:]
        group.append(w)
    if group:
        yield group


def captions(seq, duration, path, samples, joins=(), mixed=False):
    # Refine approximate ASR times only near distinct acoustic phrase boundaries.
    starts, ends = [], []
    first = last = count = 0
    def flush():
        if count > 100:
            starts.append(round(first/16))
            ends.append(round(last/16))
    for offset in range(0,len(samples),30*RATE):
        live = np.flatnonzero(np.abs(samples[offset:offset+30*RATE]) > .002) + offset
        for group in np.split(live,np.flatnonzero(np.diff(live)>.2*RATE)+1):
            if not len(group):
                continue
            if not count or group[0]-last>.2*RATE:
                flush()
                first, count = group[0], 0
            last = group[-1]
            count += len(group)
    flush()
    def near(t, candidates):
        i = bisect_left(candidates,t)
        nearest = min(candidates[max(0,i-1):i+1], key=lambda x: abs(x-t), default=t)
        return nearest if abs(t-nearest) <= 320 else t
    prev = 0
    cues = []
    with path.open('w', encoding='utf8') as out:
        for i, g in enumerate(caption_groups(seq, joins, mixed), 1):
            start = max(prev, near(round(g[0].start*1000), starts))
            end = min(int(duration*1000), max(start+1, near(round(g[-1].end*1000), ends)))
            if start >= end:
                raise RuntimeError('Метка субтитров за пределами видео')
            text = caption_lines(g)
            cues.append((start,end,text))
            print(i, f'{stamp(start)} --> {stamp(end)}', text,
                  '', sep='\n', file=out)
            prev = end
    return cues


def mux_captions(video, srt, lang, output):
    ff('-i', video, '-i', srt, '-map','0:v:0','-map','0:a:0','-map','1:s:0',
       '-c','copy','-c:s','mov_text','-metadata:s:s:0','language='+lang,
       '-disposition:s:0','default','-movflags','+faststart',output)
    output.replace(video)


def embed_captions(folder, lengths, cues, language):
    """Intersect global millisecond cues with each clip, without re-encoding."""
    elapsed = 0
    first = 0
    tagged = 0
    lang = {'ru':'rus', 'de':'deu', 'en':'eng'}.get(language, 'und')
    with TemporaryDirectory(dir=folder) as tmp:
        srt = Path(tmp)/'local.srt'
        output = Path(tmp)/'tagged.mp4'
        mux_captions(folder/'preview.mp4',folder/'captions.srt',lang,output)
        for clip, duration in zip(sorted((folder/'clips').glob('*.mp4')), lengths, strict=True):
            left = round(elapsed*1000)
            elapsed += duration
            right = round(elapsed*1000)
            while first < len(cues) and cues[first][1] <= left:
                first += 1
            if first == len(cues) or cues[first][0] >= right:
                continue
            with srt.open('w', encoding='utf8') as out:
                for i in range(first, len(cues)):
                    a, b, text = cues[i]
                    if a >= right:
                        break
                    start, end = max(a,left)-left, min(b,right)-left
                    print(i-first+1, f'{stamp(start)} --> {stamp(end)}', text, '', sep='\n', file=out)
            mux_captions(clip,srt,lang,output)
            tagged += 1
    return tagged


def main():
    for name in ('input','output'):
        (ROOT/name).mkdir(exist_ok=True)
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('source', nargs='?', type=Path)
    p.add_argument('--speed', type=float, default=1.)
    p.add_argument('--pause', type=float, default=.6)
    local = ROOT/'work'/'model'
    p.add_argument('--model', default=str(local) if (local/'model.bin').exists() else 'small')
    opt = p.parse_args()
    if not (.5 <= opt.speed <= 2 and .3 <= opt.pause < math.inf):
        p.error('Скорость от 0.5 до 2, порог паузы от 0.3 с')
    src = opt.source
    if src is None:
        files = [f for f in (ROOT/'input').iterdir() if f.is_file() and
                 f.suffix.lower() in {'.mp4','.mov','.mkv','.webm','.avi','.m4v'}]
        if len(files) != 1:
            p.error('Укажите файл или оставьте одно видео в input.')
        src = files[0]
    v, a, duration = probe(src)
    fps = Fraction(v['avg_frame_rate'] if v['avg_frame_rate'] != '0/0'
                   else v['r_frame_rate']).limit_denominator(1001)
    if not 0 < fps <= 240 or any(n%2 for n in info(v)):
        p.error('Нужны чётные размеры кадра и частота до 240 fps.')
    print(src.name, info(v), fps, 'fps', a['codec_name'], duration, 'с', flush=True)
    samples = audio(src)[:round(duration*RATE)]
    opts = VadOptions(min_silence_duration_ms=350, speech_pad_ms=0)
    speech = [(s['start']/RATE,s['end']/RATE) for s in get_speech_timestamps(samples,opts)]
    if not speech:
        raise SystemExit('Уверенная речь не обнаружена')
    model = WhisperModel(opt.model, device='cpu', compute_type='int8', cpu_threads=2)
    before = words(model, samples)
    if not any(w.probability > .45 and w.start < b and w.end > a
               for w in before for a,b in speech):
        raise SystemExit('Речь не подтверждена распознаванием')
    dest = ROOT/'output'/datetime.now().strftime('%Y%m%d-%H%M%S-%f')
    dest.mkdir()
    notes = []
    for pad in (.15, .32):
        with TemporaryDirectory(dir=dest) as folder:
            tmp = Path(folder)
            (tmp/'clips').mkdir()
            spans = plan(samples, speech, before, duration, opt.pause, pad, notes, speed=opt.speed)
            preview, length, lengths = render(src, tmp, spans, opt.speed, fps)
            if info(probe(preview)[0]) != info(v):
                raise RuntimeError('Изменилась ориентация или размер')
            final_audio = audio(preview)
            after = words(model, final_audio)
            lost = missing(before,after)
            if lost and pad == .15:
                notes.append('Границы расширены после сравнения текста')
                continue
            if not after:
                raise SystemExit('В preview не удалось распознать речь')
            captions(after, length, tmp/'captions.srt', final_audio, mixed=german_context(after))
            for w in lost:
                notes.append(f'{w.start:.2f} с: проверить слово «{w.word.strip()}».')
            summary = (f'{duration:.3f} → {length:.3f} с, {len(spans)} клип(а), '
                       f'скорость {opt.speed:g}×, сумма {sum(lengths):.3f} с.\n'
                       f'Слов до/после: {len(before)}/{len(after)}.')
            report = [summary,'Исходные таймкоды в секундах:',*dict.fromkeys(notes),
                      'Проверить на слух шумы и смешение языков',
                      'Карта монтажа:']
            report.extend(f'{i:03}: {s:.3f}–{e:.3f}' for i,(s,e) in enumerate(spans,1))
            (tmp/'review.txt').write_text('\n'.join(report)+'\n', encoding='utf8')
            for item in list(tmp.iterdir()):
                item.rename(dest/item.name)
            print(summary, dest, sep='\n')
            break


if __name__ == '__main__':
    main()
