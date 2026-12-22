# MonJeuHack — journal des commandes (chargé par /etc/bash.bashrc pour les shells interactifs).
# À chaque prompt, émet une séquence OSC invisible :  ESC ] 6973 ; <code_retour> ; <commande_base64> BEL
# L'API la retire du flux affiché et l'enregistre dans la table command_log (historique, cheat-sheets, scope).
# Rien n'est envoyé ailleurs : c'est ton propre cockpit local qui lit ce marqueur.
case "$-" in *i*) ;; *) return 0 2>/dev/null || exit 0 ;; esac
[ -n "${BASH_VERSION:-}" ] || return 0

# ignorespace : une commande précédée d'une espace n'est ni gardée dans l'historique ni journalisée.
HISTCONTROL=ignorespace
HISTSIZE=5000
HISTFILESIZE=10000
shopt -s histappend 2>/dev/null

__mjh_last_n=""
__mjh_ready=""
__mjh_prompt_hook() {
  local ec=$? line n cmd
  line=$(HISTTIMEFORMAT='' builtin history 1 2>/dev/null)
  n=$(printf '%s' "$line" | sed -E 's/^ *([0-9]+).*/\1/')
  # Premier prompt : on mémorise seulement la position dans l'historique.
  if [ -n "$__mjh_ready" ] && [ "$n" != "$__mjh_last_n" ]; then
    cmd=$(printf '%s' "$line" | sed -E 's/^ *[0-9]+\*? *//')
    [ -n "$cmd" ] && printf '\033]6973;%s;%s\007' "$ec" "$(printf '%s' "$cmd" | base64 -w0)"
  fi
  __mjh_last_n=$n
  __mjh_ready=1
  builtin history -a 2>/dev/null
  return $ec
}
case ";${PROMPT_COMMAND:-};" in
  *"__mjh_prompt_hook"*) ;;
  *) PROMPT_COMMAND="__mjh_prompt_hook${PROMPT_COMMAND:+;$PROMPT_COMMAND}" ;;
esac
