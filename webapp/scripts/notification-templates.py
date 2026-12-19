#!/usr/bin/env python3
"""Regenerates src/notification-templates.json from the app's
lib/services/notification_l10n.dart (the one source of the notice wording).

Run after any change to the app's notification templates:
  python3 scripts/notification-templates.py [/path/to/She]
Needs the Flutter SDK's dart on PATH. The templates are read by running the
Dart file with a stub L10n; the word lists inside the helpers are read from
their const map literals, in source order (see notificationL10n.js)."""
import json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
APP = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '../../../She')
SRC = open(os.path.join(APP, 'lib/services/notification_l10n.dart'), encoding='utf-8').read()
OUT = os.path.join(HERE, '../src/notification-templates.json')
HELPERS = ['_credits', '_publishedName', '_mute', '_violation', '_reportParts', '_contentKind',
           '_restriction', '_restrictedUntil', '_thisAuthor', '_planChanges']

# 1. Templates: run the Dart file with a stub L10n and print them as JSON.
stub = '''import 'dart:convert';
class _T { String localeName = 'en';
  @override dynamic noSuchMethod(Invocation i) => ''; }
class L10n { static dynamic t = _T(); }
'''
names = ' '.join(f"if (identical(f, NotificationL10n.{h})) return '{h}';" for h in HELPERS)
tail = '''
String _nameOf(Function f) { %s throw 'unknown helper'; }
List<Map<String, dynamic>> _dump(List<_Template> list) => [
  for (final t in list) {'pattern': t.pattern.pattern, 'text': t.text,
    'parts': {for (final e in t.parts.entries) '${e.key}': _nameOf(e.value)}}
];
void main() => print(jsonEncode({'titles': _dump(NotificationL10n._titles), 'contents': _dump(NotificationL10n._contents)}));
''' % names
body = re.sub(r"^import .*\n", '', SRC, flags=re.M)
with tempfile.TemporaryDirectory() as tmp:
    path = os.path.join(tmp, 'dump.dart')
    open(path, 'w', encoding='utf-8').write(stub + body + tail)
    data = json.loads(subprocess.run(['dart', 'run', path], check=True, capture_output=True, text=True).stdout)

# 2. Word lists: the const map literals inside the helpers, in source order.
def dart_map(text, i):
    depth, j = 0, i
    while True:
        if text[j] == "'":
            j = text.index("'", j + 1)
        elif text[j] == '{':
            depth += 1
        elif text[j] == '}':
            depth -= 1
            if not depth:
                break
        j += 1
    lit = text[i:j + 1]
    lit = re.sub(r"'((?:[^'\\]|\\.)*)'", lambda m: json.dumps(m.group(1).replace("\\'", "'").replace('\\$', '$')), lit)
    lit = re.sub(r',(\s*})', r'\1', lit)
    return json.loads(lit)

start = SRC.index('static String _credits(')
maps = [dart_map(SRC[start:], m.end() - 1) for m in re.finditer(r'const \{', SRC[start:])]
keys = ['published', 'mute', 'reportParts', 'contentKind', 'restriction', 'permanent', 'until',
        'thisAuthor', 'planName', 'planPrice', 'planFixed']
if len(maps) < len(keys):
    sys.exit(f'expected {len(keys)} word lists, found {len(maps)}: update this script')
data['words'] = dict(zip(keys, maps))
json.dump(data, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f"{len(data['titles'])} titles, {len(data['contents'])} contents -> {OUT}")
