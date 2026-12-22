# syntax=docker/dockerfile:1.19
#
# NebulaHome in one image: PostgreSQL with TimescaleDB, NATS and every platform service,
# supervised by s6-overlay. See ARCHITECTURE.md 14 (Production) and infra/README.md.
#
#   docker compose -f infra/docker-compose.yml up -d --build     (pnpm docker:up)
#
# The stages: `otbr` compiles the OpenThread Border Router; `build` compiles the workspace;
# `dependencies` installs what it runs with; `test` is `build` with the PostgreSQL client, for the
# integration tests that need pg_dump; `timescale` is the TimescaleDB image without the versions no
# house is on; `runtime` is that, with Node, NATS, the border router and s6 added, and the workspace
# in /app.
#
# What a house downloads is as much a concern here as what runs: a layer changes only when what is
# in it does, so an update is the platform's own code and little else.

ARG NODE_IMAGE=node:22-alpine3.23
ARG TIMESCALE_IMAGE=timescale/timescaledb:2.29.2-pg16
ARG NATS_IMAGE=nats:2.14.6-alpine
# The TimescaleDB versions the image ships, of the dozens in the image it is made from (400 MB of the
# download): the one a new house is made with, and those of earlier releases of Nebula Home, which
# a house updating from them is on until `init-db` brings it up. When TIMESCALE_IMAGE moves, add the
# new version and keep the old ones.
ARG TIMESCALE_VERSIONS="2.29.2"
# The Alpine release the TimescaleDB image is built on (its /etc/alpine-release): what is compiled
# here links against the same musl and libstdc++ the runtime has.
ARG ALPINE_IMAGE=alpine:3.23.5

FROM ${NODE_IMAGE} AS node
FROM ${NATS_IMAGE} AS nats

# ---------------------------------------------------------------------------------------------
# otbr: the OpenThread Border Router, for the Thread broker's local mode
# ---------------------------------------------------------------------------------------------
# No distribution packages it, so it is built from a pinned commit (release v2026.10.0), with its
# submodules at the commits that commit records. Only what the platform uses: the REST server the
# hub talks to, OpenThread's own mDNS (no avahi or mDNSResponder daemon to run) with its SRP
# advertising and discovery proxies, border routing. No D-Bus, web page, backbone router, NAT64,
# TREL or firewall (that one would need ipset and ip6tables). Thread's own data in /data/thread.
FROM ${ALPINE_IMAGE} AS otbr

ARG OTBR_REPOSITORY=https://github.com/openthread/ot-br-posix
ARG OTBR_COMMIT=cb4bdae242b22287cded07ae3aa10347c2d16d9b

RUN apk add --no-cache build-base cmake ninja git linux-headers pkgconf

WORKDIR /src/ot-br-posix
RUN git init -q . && \
    git fetch -q --depth 1 "$OTBR_REPOSITORY" "$OTBR_COMMIT" && \
    git checkout -q FETCH_HEAD && \
    git submodule update -q --init --recursive --depth 1

# The policy minimum: Alpine's CMake 4 refuses the bundled cJSON's `cmake_minimum_required` 2.8.
RUN cmake -S . -B build -G Ninja \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_INSTALL_PREFIX=/usr/local \
      -DCMAKE_POLICY_VERSION_MINIMUM=3.5 \
      -DBUILD_TESTING=OFF \
      -DOTBR_REST=ON \
      -DOTBR_WEB=OFF \
      -DOTBR_DBUS=OFF \
      -DOTBR_MDNS=openthread \
      -DOTBR_BORDER_ROUTING=ON \
      -DOTBR_BACKBONE_ROUTER=OFF \
      -DOTBR_NAT64=OFF \
      -DOTBR_TREL=OFF \
      -DOT_FIREWALL=OFF \
      -DOT_POSIX_SETTINGS_PATH='"/data/thread"' && \
    cmake --build build --target otbr-agent && \
    DESTDIR=/out cmake --install build --strip

# ---------------------------------------------------------------------------------------------
# build: install, compile, and sort what runs from what it runs with
# ---------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS toolchain

ENV HUSKY=0 \
    CI=true \
    PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH

RUN corepack enable && corepack prepare pnpm@11.20.0 --activate

FROM toolchain AS build

WORKDIR /src

# The lockfile alone first: the package store is fetched once and cached until it changes. The
# installs prefer that store but may download: BuildKit can empty a cache mount while the layers
# that filled it stay cached.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# The local folders' archives are left out here and copied in the runtime stage alone, so changing
# one rebuilds nothing.
COPY --exclude=infra/local-packages --exclude=infra/local-integrations . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prefer-offline && \
    pnpm build

# /out/app: the tree that runs, without its dependencies - each workspace's built output with the
# files it reads at runtime, the migrations and the icon catalogue. No package and no integration
# ships in the image: packet-manager installs them.
#
# /out/manifests: what the dependencies are installed from, every package.json without its version.
# A release changes the version of them all and seldom a dependency: left in, each release would
# make the dependencies' layer anew, and every house download it again.
RUN mkdir -p /out/app /out/manifests && \
    cp package.json pnpm-workspace.yaml /out/app/ && \
    cp pnpm-lock.yaml pnpm-workspace.yaml /out/manifests/ && \
    for dir in apps/* packages/*; do \
      [ -f "$dir/package.json" ] || continue; \
      mkdir -p "/out/app/$dir" && cp "$dir/package.json" "/out/app/$dir/"; \
      if [ -d "$dir/dist" ]; then cp -a "$dir/dist" "/out/app/$dir/"; fi; \
    done && \
    cp -a packages/db/migrations /out/app/packages/db/ && \
    cp packages/icons/catalogue.json /out/app/packages/icons/ && \
    (cd /out/app/packages && rm -rf ui eslint-config prettier-config tsconfig) && \
    node -e ' \
      const { mkdirSync, readFileSync, writeFileSync } = require("node:fs"); \
      const { dirname } = require("node:path"); \
      for (const file of process.argv.slice(1)) { \
        const { version, ...manifest } = JSON.parse(readFileSync(file, "utf8")); \
        mkdirSync(dirname(`/out/manifests/${file}`), { recursive: true }); \
        writeFileSync(`/out/manifests/${file}`, JSON.stringify(manifest)); \
      }' package.json apps/*/package.json packages/*/package.json

# ---------------------------------------------------------------------------------------------
# dependencies: what the platform runs with
# ---------------------------------------------------------------------------------------------
# Production dependencies only, in the workspace's own layout. Left out: the web-ui's, served as
# built files; the integration SDK's - the hub reads only its package.json, the contract's version,
# and its builder is an author's tool; and the lint rules', which are the workspace's own
# `dependencies` and would bring ESLint and TypeScript along.
FROM toolchain AS dependencies

WORKDIR /app
COPY --from=build /out/manifests ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prefer-offline --prod --ignore-scripts \
      --filter '!@nebulahome/web-ui' --filter '!@nebulahome/ui' \
      --filter '!@nebulahome/integration-sdk' --filter '!@nebulahome/eslint-config' && \
    (cd packages && rm -rf ui eslint-config prettier-config tsconfig) && rm pnpm-lock.yaml

# ---------------------------------------------------------------------------------------------
# test: the build with the PostgreSQL client, for the backup's integration tests
# ---------------------------------------------------------------------------------------------
FROM build AS test

RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    apk add --no-cache postgresql16-client && \
    pnpm install --frozen-lockfile --prefer-offline

# ---------------------------------------------------------------------------------------------
# timescale: the database's image, with the TimescaleDB versions a house may be on
# ---------------------------------------------------------------------------------------------
FROM ${TIMESCALE_IMAGE} AS timescale

ARG TIMESCALE_VERSIONS

# `timescaledb-<version>.so`, `timescaledb-tsl-<version>.so`; `timescaledb--<version>.sql`, and
# `timescaledb--<from>--<to>.sql` between two. The last line refuses a list without the version a new
# house is made with.
RUN set -eu; \
    ships() { case " $TIMESCALE_VERSIONS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }; \
    cd "$(pg_config --pkglibdir)"; \
    for file in timescaledb-*.so; do \
      version="${file#timescaledb-}"; version="${version#tsl-}"; \
      ships "${version%.so}" || rm "$file"; \
    done; \
    cd "$(pg_config --sharedir)/extension"; \
    for file in timescaledb--*.sql; do \
      versions="${file#timescaledb--}"; versions="${versions%.sql}"; \
      { ships "${versions%%--*}" && ships "${versions##*--}"; } || rm "$file"; \
    done; \
    test -f "timescaledb--$(sed -n "s/^default_version = '\(.*\)'$/\1/p" timescaledb.control).sql"

# ---------------------------------------------------------------------------------------------
# runtime
# ---------------------------------------------------------------------------------------------
# On nothing, with the database's files copied in: made on its image, the versions removed above
# would still be downloaded, in the layers below. What the image said besides its files is said here.
FROM scratch AS runtime

COPY --from=timescale / /
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    LANG=en_US.utf8 \
    PG_MAJOR=16
STOPSIGNAL SIGINT
WORKDIR /

ARG S6_OVERLAY_VERSION=3.2.1.0
ARG TARGETARCH

# Node from the official image built on the same Alpine: this Alpine's own package is Node 24,
# and the platform is written for 22.
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=nats /usr/local/bin/nats-server /usr/local/bin/nats-server
# The border router and its command line; they need only the libstdc++ and libgcc below.
COPY --from=otbr /out/usr/local/sbin/otbr-agent /out/usr/local/sbin/ot-ctl /usr/local/sbin/

# libstdc++ for Node; cifs-utils and nfs-utils for the backup's network locations; openssl for
# the generated keys and certificate; tzdata so a TZ is honoured; the Docker command line and its
# compose plugin, which the supervisor runs the owner's compose projects with. nftables and
# conntrack-tools are netwatch's: the firewall reads connections and sets its rules with them.
RUN apk add --no-cache libstdc++ libgcc cifs-utils nfs-utils openssl tzdata xz \
    docker-cli docker-cli-compose nftables conntrack-tools

RUN set -eux; \
    case "${TARGETARCH:-amd64}" in \
      amd64) s6arch=x86_64 ;; \
      arm64) s6arch=aarch64 ;; \
      *) echo "unsupported architecture ${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    base="https://github.com/just-containers/s6-overlay/releases/download/v${S6_OVERLAY_VERSION}"; \
    for part in noarch "${s6arch}"; do \
      wget -qO "/tmp/s6-${part}.tar.xz" "${base}/s6-overlay-${part}.tar.xz"; \
      wget -qO "/tmp/s6-${part}.tar.xz.sha256" "${base}/s6-overlay-${part}.tar.xz.sha256"; \
      (cd /tmp && sed "s| .*| /tmp/s6-${part}.tar.xz|" "/tmp/s6-${part}.tar.xz.sha256" | sha256sum -c -); \
      tar -C / -Jxpf "/tmp/s6-${part}.tar.xz"; \
      rm "/tmp/s6-${part}.tar.xz" "/tmp/s6-${part}.tar.xz.sha256"; \
    done

# The account the Node services run as. The backup service runs as root: it mounts shares. In
# `dialout` (gid 20, as on Debian and Ubuntu hosts), which owns the serial ports passed in from
# the host: the hub's Serial broker opens them.
RUN addgroup -S -g 1000 nebula && adduser -S -D -H -u 1000 -G nebula nebula && \
    addgroup nebula dialout
# The api runs as an account of its own. A process can read the environment of every other process
# of its user, and the integrations and the packages run as `nebula`: the api holds what must stay
# out of their reach, the key that signs sign-ins and the one database role that writes the
# firewall's rules. In the `nebula` group, to read the packages' folders.
RUN addgroup -S -g 1001 nebula-api && adduser -S -D -H -u 1001 -G nebula-api nebula-api && \
    addgroup nebula-api nebula
# So does `logger`, and the files the services' lines wait in: until it takes them out, a line may
# hold a secret no integration or package should read.
RUN addgroup -S -g 1002 nebula-logger && adduser -S -D -H -u 1002 -G nebula-logger nebula-logger

# The dependencies first: a release leaves this layer as it was, and the next holds its own code.
COPY --from=dependencies /app /app
COPY --from=build /out/app /app
COPY infra/docker/s6-rc.d /etc/s6-overlay/s6-rc.d
COPY infra/docker/scripts /etc/s6-overlay/scripts
COPY infra/docker/bin /usr/local/bin
# For now, while packages and integrations are tried before any index has them: what the local
# folders hold when the image is built ships in it, offered in the store as local files. A folder
# mounted over these paths (infra/docker-compose.yml) wins.
COPY --chown=nebula:nebula infra/local-packages /app/local-packages
COPY --chown=nebula:nebula infra/local-integrations /app/local-integrations

RUN chmod +x /etc/s6-overlay/scripts/* /usr/local/bin/nebula-* \
             /etc/s6-overlay/s6-rc.d/*/run /etc/s6-overlay/s6-rc.d/*/finish 2>/dev/null || true; \
    node --version

# The release, given by `pnpm release:*` (scripts/release.ts). Last, so a new version
# rebuilds nothing above it. The label is how the supervisor reads a pulled image's version, the
# file how every service reads its own: a file of the image, never a variable, which a container
# keeps from whoever made it (packages/config, imageVersion).
ARG NEBULA_VERSION=0.0.0-dev
LABEL org.opencontainers.image.version=$NEBULA_VERSION \
      org.opencontainers.image.source=https://github.com/nebulahome/platform
RUN printf '%s\n' "$NEBULA_VERSION" > /app/VERSION

# S6_KILL_GRACETIME is waited out in full on every stop, after s6 has already stopped every
# service in order: it is only for a stray process, and one second keeps a restart from sitting
# idle. S6_SERVICES_GRACETIME is how long each service has to stop.
ENV PATH=/command:$PATH \
    NODE_ENV=production \
    LOG_LEVEL=info \
    NEBULA_DATA_DIR=/data \
    PACKET_MANAGER_LOCAL_DIR=/app/local-packages \
    PACKET_MANAGER_LOCAL_INTEGRATIONS_DIR=/app/local-integrations \
    PGDATA=/var/lib/postgresql/data \
    NEBULA_PG_PORT=5433 \
    PGPORT=5433 \
    NEBULA_NATS_PORT=4223 \
    NEBULA_NATS_MONITOR_PORT=8223 \
    API_PORT=4100 \
    PROXY_HTTP_PORT=8080 \
    PROXY_HTTPS_PORT=8443 \
    PROXY_TLS_MODE=self-signed \
    S6_BEHAVIOUR_IF_STAGE2_FAILS=2 \
    S6_KILL_GRACETIME=1000 \
    S6_SERVICES_GRACETIME=15000 \
    S6_CMD_WAIT_FOR_SERVICES_MAXTIME=0

VOLUME ["/data", "/var/lib/postgresql/data", "/var/lib/nats"]
# The page, and the house's MQTT broker (the hub's own) for the devices on the network.
EXPOSE 8080 8443 1883

# Every service, not just the proxy (infra/docker/bin/nebula-healthcheck); ten minutes on a first
# start, for a long migration - a check that passes ends them early, and until one does it is asked
# every two seconds (Docker 25 or newer): an update waits on it.
HEALTHCHECK --interval=30s --timeout=10s --start-period=600s --start-interval=2s --retries=3 \
  CMD ["/usr/local/bin/nebula-healthcheck"]

ENTRYPOINT ["/init"]
# The TimescaleDB image's own command would be run by s6 as the container's program.
CMD []
