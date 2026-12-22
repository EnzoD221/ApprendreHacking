# syntax=docker/dockerfile:1.7
# AttackBox MonJeuHack (Phase 2) : Kali rolling allégée, utilisateur NON-root, aucun service exposé.
# Construite et lancée par « pnpm lab:up » (docker compose --profile lab).
# Le cockpit s'y connecte uniquement par « docker exec » (jamais de shell sur l'hôte).
ARG BASE_IMAGE=kalilinux/kali-rolling
FROM ${BASE_IMAGE}

ARG DEBIAN_FRONTEND=noninteractive
# Outils pédagogiques de la Phase 2 (la liste grandira avec les rooms).
# Remarque : ffuf et whatweb n'existent que dans les dépôts Kali ; on les ignore s'ils sont absents.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      bash bash-completion ca-certificates coreutils curl wget dnsutils iputils-ping iproute2 \
      netcat-openbsd nmap openssh-client python3 jq less nano vim-tiny file xxd procps man-db manpages \
 && (apt-get install -y --no-install-recommends ffuf || echo "ffuf indisponible sur cette base, ignoré") \
 && rm -rf /var/lib/apt/lists/* \
 # ping : on retire ses « file capabilities » (bloquées par no-new-privileges) ; il utilise alors
 # les sockets ICMP non privilégiés autorisés par net.ipv4.ping_group_range (docker-compose.yml).
 && cp /usr/bin/ping /tmp/ping && mv -f /tmp/ping /usr/bin/ping && chmod 0755 /usr/bin/ping

# Utilisateur de travail « operator » (UID/GID 1000, groupe « audit ») : pas de sudo, pas de mot de passe.
# Le groupe système « operator » existe déjà sur les bases Debian/Kali : on n'y touche pas.
RUN set -eux; \
    existing="$(getent passwd 1000 | cut -d: -f1 || true)"; \
    if [ -n "$existing" ]; then userdel -r "$existing"; fi; \
    if getent group 1000 >/dev/null; then groupdel "$(getent group 1000 | cut -d: -f1)"; fi; \
    groupadd --gid 1000 audit; \
    useradd --create-home --uid 1000 --gid audit --shell /bin/bash operator

# Journal des commandes : marqueur OSC émis à chaque prompt (lu par l'API, invisible à l'écran).
COPY mjh-hook.sh /etc/profile.d/mjh-hook.sh
RUN chmod 0644 /etc/profile.d/mjh-hook.sh \
 && printf '\n# MonJeuHack : journal des commandes du cockpit\n[ -r /etc/profile.d/mjh-hook.sh ] && . /etc/profile.d/mjh-hook.sh\n' >> /etc/bash.bashrc

# Fichiers de la room « Premier contact » (données factices).
COPY --chown=1000:1000 mission/ /home/operator/mission/
RUN chmod -R u+rwX,go-rwx /home/operator/mission

USER operator
WORKDIR /home/operator
ENV TERM=xterm-256color LANG=C.UTF-8
LABEL monjeuhack.managed="true" monjeuhack.role="attackbox"
# Le conteneur ne fait rien par lui-même : les shells sont ouverts par le cockpit via docker exec.
CMD ["sleep", "infinity"]
