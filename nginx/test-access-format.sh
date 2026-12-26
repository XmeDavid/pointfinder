#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost \
    -keyout "$fixture/privkey.pem" -out "$fixture/fullchain.pem" 2>/dev/null

for config in web/nginx.conf nginx/nginx.conf nginx/nginx.local.conf; do
    destination=/etc/nginx/nginx.conf
    if [[ $config == web/* ]]; then destination=/etc/nginx/conf.d/default.conf; fi
    touch "$fixture/access.log"
    docker run --rm --network none --add-host backend:127.0.0.1 --add-host grafana:127.0.0.1 \
        --add-host pointfinder-backend-v4djml:127.0.0.1 \
        -v "$root/$config:$destination:ro" -v "$root/nginx/access-format.conf:/etc/nginx/access-format.conf:ro" \
        -v "$root/${config%%/*}/security-headers.conf:/etc/nginx/security-headers.conf:ro" \
        -v "$fixture:/etc/nginx/certs:ro" -v "$fixture:/etc/letsencrypt/live/pointfinder.pt:ro" \
        -v "$fixture/access.log:/var/log/nginx/access.log" --entrypoint sh "${NGINX_IMAGE:-nginx:1.27-alpine}" -ec '
            nginx -T >/dev/null
            nginx
            curl --silent --show-error --max-time 5 --output /dev/null --referer https://example.test/ref-fixture \
                "http://localhost/tag/path-fixture?query-fixture"
        '
    [[ $(wc -l <"$fixture/access.log") -eq 1 ]]
    grep -Eq '^requestId=[[:xdigit:]]{32} method=GET route=tag status=[0-9]{3} duration=[0-9]+\.[0-9]+$' "$fixture/access.log"
    printf 'PASS %s\n' "$config"
    : >"$fixture/access.log"
done
