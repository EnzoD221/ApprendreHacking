# syntax=docker/dockerfile:1.7
# Bastion pédagogique « bastion.lab » (Phase 5) : sshd SANS root, un seul compte (« audit »).
# Contexte de construction : labs/ (voir docker-compose.yml). Démarré uniquement par l'API du cockpit.
FROM ubuntu:24.04
ARG DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssh-server iproute2 netcat-openbsd curl \
 && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_*

# Mot de passe de lab, volontairement public (il figure dans le brief de la room).
# sshd tourne sous le compte « audit » : il doit pouvoir lire l'empreinte, d'où sa présence dans /etc/passwd.
RUN set -eux; \
    userdel -r ubuntu 2>/dev/null || true; \
    useradd --create-home --uid 1000 --shell /bin/bash audit; \
    echo 'audit:Bastion-Lab-2026' | chpasswd; \
    hash="$(awk -F: '$1 == "audit" { print $2 }' /etc/shadow)"; \
    sed -i "s|^audit:[^:]*:|audit:${hash}:|" /etc/passwd; \
    sed -i '/^audit:/d' /etc/shadow; \
    mkdir -p /etc/mjh-sshd; \
    ssh-keygen -q -t ed25519 -N '' -f /etc/mjh-sshd/host_ed25519; \
    chown -R audit:audit /etc/mjh-sshd

COPY targets/bastion/sshd_config /etc/mjh-sshd/sshd_config
COPY --chown=audit:audit targets/bastion/LISEZMOI.txt /home/audit/LISEZMOI.txt
# Même journal des commandes que l'AttackBox : le marqueur traverse la session SSH jusqu'au cockpit.
COPY attackbox/mjh-hook.sh /etc/profile.d/mjh-hook.sh
RUN chmod 0644 /etc/profile.d/mjh-hook.sh /etc/mjh-sshd/sshd_config

USER audit
WORKDIR /home/audit
EXPOSE 2222
LABEL monjeuhack.managed="true" monjeuhack.image="lab-bastion"
CMD ["/usr/sbin/sshd", "-D", "-e", "-f", "/etc/mjh-sshd/sshd_config"]
