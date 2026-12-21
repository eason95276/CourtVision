"""Validate the public archive and derive comparable pregame outcomes at build time."""
import hashlib
import json
import math
from datetime import datetime
from pathlib import Path


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def instant(raw):
    dt = datetime.fromisoformat(raw)
    if dt.tzinfo is None:
        raise ValueError('missing timezone')
    return dt


def comparison(record):
    game = record['game']
    if game.get('archive_entry', {}).get('kind') == 'pregame_draft':
        # Made before tip, first shared with readers after the final.
        return None
    version = record['prediction'].get('version')
    if not version or game['status'] not in ('final', 'post', 'completed', 'finished'):
        return None
    forecast = version.get('judgment', {}).get('final_prediction') or {}
    side = forecast.get('winner_side')
    margin, total = forecast.get('expected_margin'), forecast.get('expected_total')
    home, away = game['home'].get('score'), game['away'].get('score')
    if (side not in ('home', 'away') or not all(map(number, (margin, total, home, away)))
            or min(away, home, margin, total) < 0 or home == away):
        return None
    tip = instant(game['tipoff'])
    if not all(version.get(k) and instant(version[k]) < tip
               for k in ('input_cutoff_at', 'generated_at', 'published_at')):
        return None
    signed = margin if side == 'home' else -margin
    return dict(stage=version.get('stage'), correct=(home > away) == (side == 'home'),
                predicted_margin=signed, predicted_total=total,
                margin_error=abs(home-away-signed), total_error=abs(home+away-total))


def verified_reading(record, checksum, note):
    """Never overlay an editor's text on another game's or another run's record."""
    g, v = record['game'], record['prediction']['version']
    post = record['postgame']['postgame']
    patch = note['reading']
    if patch['source'] != checksum or patch['base'] != v['version_id']:
        return None
    if (post.get('base_prediction_version_id') != patch['base']
            or post['version_id'] != note['version']
            or g['postgame']['version_id'] != note['version']
            or not patch['paragraphs'] or not all(isinstance(p, str) and p.strip()
                                                  for p in patch['paragraphs'])):
        raise ValueError('Unbound editorial revision')
    if 'history' in patch:
        trail = patch['history']
        digest = hashlib.sha256(json.dumps(trail, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
        early, final = trail
        prediction = v['judgment']['final_prediction']
        if (patch['proof'] != digest or patch['tip'] != g['tipoff']
                or early['stage'] != 'EARLY_PREVIEW' or final['stage'] != v['stage']
                or v['stage'] != 'FINAL_PREGAME' or final['version'] != v['version_id']
                or final['at'] != v['published_at'] or final['cutoff'] != v['input_cutoff_at']
                or early['version'] == final['version']
                or not instant(early['cutoff']) <= instant(early['at']) < instant(final['cutoff'])
                <= instant(final['at']) < instant(g['tipoff'])
                or final['side'] != prediction['winner_side']
                or final['margin'] != prediction['expected_margin']
                or final['total'] != prediction['expected_total']
                or final['prob'] != prediction['win_probability']):
            raise ValueError('Invalid history or changed prediction')
    return dict(patch, post=post['version_id'], reviewed=post['generated_at'])


def prepare(directory, notes=None):
    root = Path(directory)
    index = json.loads((root/'index.json').read_text(encoding='utf-8'))
    seen = set()
    for row in index['games']:
        row.pop('linescore', None)
        row.pop('reading', None)
        gid = row['game_id']
        path = (root/row['file']).resolve()
        if (gid in seen or path.parent != (root/'games').resolve()
                or row['file'] != 'games/' + path.name or path.suffix != '.json'):
            raise ValueError(f'Invalid archive entry {gid}')
        seen.add(gid)
        record = json.loads(path.read_text(encoding='utf-8'))
        checksum = record.pop('public_sha256')
        blob = json.dumps(record, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
        if hashlib.sha256(blob.encode()).hexdigest() != checksum or checksum != row['public_sha256']:
            raise ValueError(f'Content hash mismatch {gid}')
        game = record['game']
        version = record['prediction'].get('version')
        post = record['postgame'].get('postgame')
        if game['id'] != gid or (post and post['game_id'] != gid):
            raise ValueError(f'Mismatched game {gid}')
        if version and (version['game_id'] != gid or row['version_id'] != version['version_id']
                        or version['version_id'] != record['prediction']['version_id']
                        or version['version_id'] != record['publication']['source_prediction_version_id']
                        or version['payload_sha256'] != record['publication']['source_prediction_payload_sha256']
                        or instant(version['game_identity']['scheduled_tipoff']) != instant(game['tipoff'])
                        or any(version['game_identity'][side+'_team_id'] != game[side]['id']
                               for side in ('home','away'))):
            raise ValueError(f'Mismatched prediction {gid}')
        card = row.get('home_record')
        archive = game.get('archive_entry')
        if archive:
            if (not card or card['game'].get('archive_entry') != archive or not version
                    or archive.get('kind') != 'pregame_draft' or version['stage'] != 'EARLY_PREVIEW'
                    or archive['version_id'] != version['version_id'] or game['status'] != 'final'
                    or 'espn:' + archive['provider_event_id'] != gid
                    or not all(instant(version[k]) < instant(game['tipoff'])
                               for k in ('generated_at', 'input_cutoff_at', 'published_at'))):
                raise ValueError(f'Invalid archived draft {gid}')
            if archive.get('observed_tipoff'):
                played = instant(archive['observed_tipoff'])
                if (not 0 < (played-instant(game['tipoff'])).total_seconds() <= 1800
                        or not 0 <= (instant(archive['first_play'])-played).total_seconds() < 60):
                    raise ValueError(f'Unverified actual start {gid}')
        if card:
            for side in ('home', 'away'):
                if any(card['game'][side].get(k) != game[side].get(k) for k in ('id','score')):
                    raise ValueError(f'Mismatched scoreboard {gid}')
            if card['game']['id'] != gid or card['prediction'].get('version_id') != row['version_id']:
                raise ValueError(f'Mismatched overview {gid}')
        row['outcome'] = comparison(record)
        if post:
            if 'base_prediction_version_id' in post and (
                    not version or post['base_prediction_version_id'] != version['version_id']):
                raise ValueError(f'Wrong pregame binding {gid}')
            row['review_title'] = post.get('title')
            note = (notes or {}).get(gid)
            if note and note.get('version') == post['version_id']:
                if 'reading' in note:
                    reading = verified_reading(record, checksum, note)
                    if reading:
                        row['reading'] = reading
                        row['review_title'] = reading['headline']
                    continue
                periods = [note.get('away'), note.get('home')]
                if (not all(isinstance(values, list) for values in periods)
                        or len(periods[0]) != len(periods[1]) or len(periods[0]) < 4
                        or any(type(n) is not int or n < 0 for values in periods for n in values)
                        or any(sum(note[side]) != game[side]['score'] for side in ('home', 'away'))):
                    raise ValueError(f'Invalid quarter totals {gid}')
                if 'edit' in note:
                    original, revised = note['edit']
                    if not original or not revised or post['article'].count(original) != 1:
                        raise ValueError(f'Unmatched score correction {gid}')
                row['linescore'] = {k: note[k] for k in ('away','home','headline','deck','edit','version','edit_basis') if k in note}
                correction = note.get('pregame_correction')
                if correction and version and correction['version'] == version['version_id']:
                    display = record['prediction']['display_projection']
                    pick = display['market_interpretation']['spread']['ats_lean_reference']
                    side = correction['side']
                    if (display['version_id'] != version['version_id'] or side not in ('away', 'home')
                            or pick['side'] != side or pick['team_id'] != game[side]['id']
                            or pick['line'] != correction['line']
                            or version['public_market_reference'][side+'_spread'] != correction['line']
                            or version['judgment']['analysis_article'].count(correction['quote']) != 1):
                        raise ValueError(f'Unmatched pregame correction {gid}')
                    row['linescore']['pregame_correction'] = correction
                recap = note.get('recap')
                if recap and recap['source'] == checksum:
                    paragraphs = recap.get('paragraphs')
                    if (not isinstance(paragraphs, list) or not paragraphs or
                            not all(isinstance(p, str) and p.strip() for p in paragraphs)):
                        raise ValueError(f'Invalid edited recap {gid}')
                    row['linescore']['recap'] = {k: recap[k] for k in ('paragraphs', 'correction')}
                if 'made' in note:
                    points = {}
                    for side in ('away', 'home'):
                        shooting = note['made'][side]
                        counts = [shooting[k] for k in ('twos', 'threes', 'free')]
                        if (shooting['team'] != game[side]['abbreviation']
                                or any(type(c) is not int or c < 0 for c in counts)
                                or counts[0]*2 + counts[1]*3 + counts[2] != game[side]['score']):
                            raise ValueError(f'Invalid scoring breakdown {gid}')
                        points[side] = [counts[0]*2, counts[1]*3, counts[2]]
                    row['linescore']['points'] = points
    return index
