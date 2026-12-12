"""Check YouTube oEmbed and public embed HTML. No media or player API requests."""

import argparse
import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPException
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

CATALOG = Path(__file__).resolve().parents[1] / 'src' / 'excerpts.json'
HOST = 'https://www.youtube-nocookie.com'
SITE = 'https://slime-stage-show.hp27654.chatgpt.site/'
ERRORS = (OSError, HTTPException, ValueError, KeyError, TypeError)


def fetch(path):
    request = Request(HOST + path, headers={'Referer': SITE, 'Accept-Language': 'en'})
    with urlopen(request, timeout=12) as response:
        return response.read(2_000_000).decode('utf-8')


def preview(html):
    # The public iframe page can embed its preview JSON in a quoted string.
    text = html.replace(r'\"', '"')
    marker = re.search(r'"previewPlayabilityStatus"\s*:\s*', text)
    if not marker:
        return 'UNKNOWN', 'No preview status in HTML'
    info, _ = json.JSONDecoder().raw_decode(text[marker.end():])
    if not isinstance(info, dict):
        return 'UNKNOWN', 'Unrecognized preview status'
    status = info.get('status', 'UNKNOWN')
    reason = info.get('reason', '')
    if info.get('playableInEmbed') is False:
        return 'UNPLAYABLE', reason or 'Embedding disabled'
    if status == 'OK' and info.get('playableInEmbed') is not True:
        return 'UNKNOWN', 'Embedding permission not specified'
    if 'not made this video available in your country' in json.dumps(info).lower():
        reason = 'The uploader has not made this video available in your country'
    return status, reason


def check(video):
    record = {key: video.get(key, '') for key in ('id', 'title', 'channel')}
    vid = record['id']
    if not re.fullmatch(r'[a-zA-Z0-9_-]{11}', str(vid)):
        return dict(record, status='INVALID', reason='Invalid video ID')
    query = urlencode({'url': 'https://www.youtube.com/watch?v=' + vid})
    warning = ''
    try:
        metadata = json.loads(fetch('/oembed?' + query))
        record.update(title=metadata['title'], channel=metadata['author_name'])
    except ERRORS as exc:
        warning = f'oEmbed failed ({exc}), using catalog metadata'
    try:
        status, reason = preview(fetch('/embed/' + vid))
    except ERRORS as exc:
        status, reason = 'UNKNOWN', f'Cannot read preview ({exc})'
    return dict(record, status=status, reason=' / '.join(filter(None, (reason, warning))))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, help='Write a JSON report, e.g. /tmp/embeds.json')
    args = parser.parse_args()
    catalog = json.loads(CATALOG.read_text(encoding='utf-8'))
    videos = {v['id']: v for row in catalog.values() for v in [row, *row.get('alternates', [])]}
    with ThreadPoolExecutor(max_workers=6) as pool:
        checked = dict(zip(videos, pool.map(check, videos.values())))
    report = {}
    for key, video in catalog.items():
        others = [checked[v['id']] for v in video.get('alternates', [])]
        entry = report[key] = dict(checked[video['id']], alternates=others)
        if entry['status'] != 'OK' or entry['reason']:
            print(key, entry['status'], entry['reason'])
    print('기본 영상', dict(Counter(v['status'] for v in report.values())))
    print('대체 영상 포함 허용', sum(v['status'] == 'OK' or any(
        a['status'] == 'OK' for a in v['alternates']) for v in report.values()), '/', len(report))
    print('임베드 미리보기 기준입니다. 지역에 따라 다르며 실제 재생과 대사 수록을 보장하지 않습니다.')
    if args.output:
        args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
