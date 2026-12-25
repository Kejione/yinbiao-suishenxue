"""Collect openly licensed recordings and preserve per-file attribution."""
import hashlib
import html
import json
import re
import subprocess
import time
from pathlib import Path
from urllib.parse import unquote, urlencode
from urllib.error import HTTPError
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent
AUDIO = ROOT / 'audio'
USER_AGENT = 'IPAStudyApp/1.0 (educational pronunciation resource; Wikimedia audio attribution)'
WIKI = 'https://en.wiktionary.org/w/api.php'
COMMONS = 'https://commons.wikimedia.org/w/api.php'


def request(url):
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers={'User-Agent': USER_AGENT}), timeout=35) as response:
                return response.read()
        except HTTPError as error:
            if error.code == 429 or attempt == 2:
                raise
            time.sleep(2 + attempt * 2)
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2 + attempt * 2)


def api(endpoint, **params):
    return json.loads(request(endpoint + '?' + urlencode({'format': 'json', **params})))


def chunks(items, size):
    for offset in range(0, len(items), size):
        yield items[offset:offset + size]


def plain(text):
    return html.unescape(re.sub(r'<[^>]+>', '', text)).strip()


def extract_audio_candidates(text, word):
    # The English section may include country and regional accent labels.
    eng = re.search(r'^==English==\s*\n(.*?)(?=^==[^=]|\Z)', text, re.M | re.S)
    if not eng:
        return {'uk': [], 'us': []}
    found = {'uk': [], 'us': []}
    for match in re.finditer(r'\{\{audio\|en\|([^|}\n]+)([^}\n]*)\}\}', eng.group(1), re.I):
        file, fields = match.groups()
        file, fields = file.strip(), fields.lower()
        if re.search(r'\b(?:uk|rp|british|england|received pronunciation)\b', fields) or re.search(r'\ben[-_ ](?:uk|gb)[-_ ]',file,re.I):
            found['uk'].append(file)
        elif re.search(r'\b(?:us|usa|american|general american)\b', fields) or re.search(r'\ben[-_ ]us[-_ ]',file,re.I):
            found['us'].append(file)
    # Prefer individual-word recordings, not phrases containing the word.
    for accent in found:
        found[accent] = sorted(set(found[accent]), key=lambda file: (
            not bool(re.search(r'[-_ ]' + re.escape(word) + r'\.(?:ogg|wav|oga|mp3)$',file,re.I)),
            len(file)))
    return found


def file_info(files):
    result = {}
    for batch in chunks(sorted(set(files)), 45):
        response = api(COMMONS, action='query', titles='|'.join('File:' + file for file in batch),
                       prop='imageinfo', iiprop='url|extmetadata', redirects=1)
        for page in response.get('query', {}).get('pages', {}).values():
            if not page.get('imageinfo'):
                continue
            info = page['imageinfo'][0]
            meta = info.get('extmetadata', {})
            val = lambda key: plain(str(meta.get(key, {}).get('value', '')))
            license_name = val('LicenseShortName')
            if not license_name.startswith(('CC BY', 'CC0', 'Public domain')):
                continue
            if 'NC' in license_name or 'ND' in license_name:
                continue
            file = page['title'][5:]
            result[file.lower().replace('_', ' ')] = {
                'url': info['url'].split('?')[0], 'source': info.get('descriptionurl'),
                'author': val('Artist') or val('Credit') or 'Wikimedia Commons contributor',
                'license': license_name, 'licenseUrl': val('LicenseUrl'),
                'description': val('ImageDescription')[:200],
            }
        time.sleep(.4)
    return result


def save_recording(key, info):
    digest = hashlib.sha256(info['url'].encode()).hexdigest()[:12]
    path = AUDIO / f'{digest}.mp3'
    if not path.exists() or path.stat().st_size < 250:
        original = AUDIO / f'{digest}.download'
        try:
            original.write_bytes(request(info['url']))
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(original), '-ac', '1',
                            '-codec:a', 'libmp3lame', '-b:a', '96k', str(path)], check=True,
                           capture_output=True)
        finally:
            if original.exists():
                original.unlink()
    return key, {**info, 'file': 'audio/' + path.name, 'changes': 'Converted to mono MP3 for mobile playback.'}


def main():
    AUDIO.mkdir(exist_ok=True)
    sounds = json.loads(subprocess.check_output(['node', '-e',
        "global.window=global;require('./data.js');console.log(JSON.stringify(PHONEMES))"], cwd=ROOT))
    words = sorted(set(example[0] for sound in sounds for example in sound['examples']))
    candidates = {}
    for batch in chunks(words, 40):
        response = api(WIKI, action='query', titles='|'.join(batch), prop='revisions',
                       rvprop='content', rvslots='main', redirects=1)
        for page in response.get('query', {}).get('pages', {}).values():
            word = page.get('title', '').lower()
            revisions = page.get('revisions', [])
            if revisions:
                content = revisions[0]['slots']['main'].get('*', '')
                candidates[word] = extract_audio_candidates(content, word)
        time.sleep(.3)
    for word in words:
        values = candidates.setdefault(word, {'uk': [], 'us': []})
        values['uk'] += [f'En-uk-{word}.ogg', f'LL-Q1860 (eng)-Vealhurl-{word}.wav']
        values['us'] += [f'En-us-{word}.ogg']
    all_names = [name for value in candidates.values() for group in value.values() for name in group]
    infos = file_info(all_names)
    selected = {}
    for word in words:
        for accent, names in candidates[word].items():
            for name in names:
                # Avoid example phrases: an explicitly named individual recording is preferred.
                item = infos.get(name.lower().replace('_', ' '))
                if item:
                    selected[f'{accent}:{word}'] = item
                    break

    # The generic IPA recordings are a complementary isolated articulatory model.
    # They are intentionally distinguished from accent-specific example-word recordings.
    ipa = json.loads(request('https://raw.githubusercontent.com/Nico-Sanchez/schwa/main/src/commons.json'))
    aliases = {'ee':'iː','ih':'ɪ','eh':'e_alt','ae':'æ','uh':'ʌ','ah':'ɑː','lot':'ɒ','oh':'ɔː_alt',
               'oo':'ʊ','uu':'uː','er':'ɜː','p':'p','b':'b','t':'t','d':'d','k':'k','g':'g',
               'f':'f','v':'v','th':'θ','dh':'ð','s':'s','z':'z','sh':'ʃ','zh':'ʒ','ch':'tʃ',
               'jh':'dʒ','h':'h','m':'m','n':'n','ng':'ŋ','l':'l','r':'r','j':'j','w':'w'}
    iso_names = {key: unquote(ipa[value]['url'].split('?')[0].split('/')[-1]).replace('_', ' ')
                 for key, value in aliases.items() if ipa.get(value)}
    iso_names['schwa'] = 'Mid-central vowel.ogg'
    iso_info = file_info(list(iso_names.values()))
    for key,name in iso_names.items():
        item = iso_info.get(name.lower().replace('_', ' '))
        if item:
            selected[f'ipa:{key}'] = item
    print(f'Found {len(selected)} licensed audio files; downloading...', flush=True)
    manifest = ROOT / 'audio-data.js'
    out = json.loads(manifest.read_text(encoding='utf-8').split('=', 1)[1].strip().rstrip(';')) if manifest.exists() else {}
    # Multiple sounds can have the same source file. Convert each source only once.
    unique = {}
    for key, info in selected.items():
        unique.setdefault(info['url'], (key, info))
    saved_by_url = {}
    for key, info in unique.values():
        existing = out.get(key)
        if existing and existing.get('url') == info['url'] and (ROOT / existing['file']).is_file():
            saved_by_url[info['url']] = existing
            continue
        try:
            _, item = save_recording(key, info)
            saved_by_url[info['url']] = item
            time.sleep(.7)
        except HTTPError as error:
            if error.code == 429:
                print('The audio host has rate-limited the downloads. Stopping this batch.', flush=True)
                break
            print(f'Could not download {info["url"]}: {error}', flush=True)
        except Exception as error:
            print(f'Could not download {info["url"]}: {error}', flush=True)
    for key, info in selected.items():
        if info['url'] in saved_by_url:
            out[key] = saved_by_url[info['url']]
    manifest.write_text('window.AUDIO_RECORDINGS = ' + json.dumps(out, ensure_ascii=False, indent=2) + ';\n',encoding='utf-8')
    missing = [f'{accent}:{word}' for word in words for accent in ('uk','us') if f'{accent}:{word}' not in out]
    print(f'Saved {len(out)} audio mappings; missing {len(missing)} accent-specific words: {", ".join(missing)}', flush=True)


if __name__ == '__main__':
    main()
