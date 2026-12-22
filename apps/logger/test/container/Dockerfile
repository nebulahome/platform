# The platform's image with Postgres, the init steps and `logger` alone, beside services that write
# what run.sh looks for. Their pipeline is the real one, taken from the image's own `api-log`.
ARG IMAGE
FROM ${IMAGE}
COPY producer.mjs samples.mjs /test/
RUN set -eu; cd /etc/s6-overlay/s6-rc.d; \
    for s in api backup core hub nats netwatch otbr packet-manager proxy supervisor; do \
      find . -path "*/dependencies.d/$s" -delete; rm -f "user/contents.d/$s" "user/contents.d/$s-log"; \
      [ "$s" = api ] || rm -rf "$s" "$s-log"; done; \
    for s in producer samples crasher; do \
      cp -r api-log "$s-log"; echo "$s" > "$s-log/consumer-for"; : > "user/contents.d/$s-log"; \
      sed -i "s#/logs/api#/logs/$s#; s#n3 s1000000#n\${LOG_FILES:-3} s\${LOG_BYTES:-1000000}#" "$s-log/run"; \
      mkdir -p "$s/dependencies.d"; echo longrun > "$s/type"; echo "$s-log" > "$s/producer-for"; : > "user/contents.d/$s"; \
      printf '#!/command/with-contenv sh\nexec 2>&1\nexec s6-setuidgid nebula node /test/%s.mjs\n' "$s" > "$s/run"; done; \
    rm -rf api api-log; \
    printf '#!/bin/sh\nexec 2>&1\necho "crasher: about to fail"\nexec node -e "throw new Error(\\"BOOT-CRASH\\")"\n' > crasher/run; \
    printf '#!/bin/sh\nif [ -e /run/halt-now ]; then echo "$1" > /run/s6-linux-init-container-results/exitcode; exec /run/s6/basedir/bin/halt; fi\nexit 125\n' > crasher/finish; \
    chmod +x crasher/finish
