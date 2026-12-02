import io
import json
import sys
import tokenize

source = sys.stdin.buffer.read()
comments = [
    (token.start, token.end)
    for token in tokenize.tokenize(io.BytesIO(source).readline)
    if token.type == tokenize.COMMENT
    and (token.start != (1, 0) or not token.string.startswith("#!"))
]
print(json.dumps(comments))
