# hi-quality-kit shell module (bash + zsh). Sourced from the marked block in ~/.bashrc / ~/.zshrc.
# Rewritten by `bun scripts/cli-tools.ts`; edit the kit's copy, not this one.

# ~/.local/bin first, once: kit symlinks (fd, bat, ast-grep, yq) and pinned release binaries live there.
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) PATH="$HOME/.local/bin:$PATH" ;;
esac
export PATH

# Interactive human shells only: agents and scripts keep plain grep/ls/cat/top behaviour.
case $- in *i*) ;; *) return 0 2>/dev/null ;; esac
[ "${HQK_NO_ALIASES:-}" = 1 ] && return 0
[ -n "${CLAUDECODE:-}${OMPCODE:-}${OMP_BASH_SESSION:-}${PI_SESSION_ID:-}${CODEX_SANDBOX:-}${CODEX_THREAD_ID:-}${CODEX_CI:-}" ] && return 0

# Default init defines z and zi only; cd stays the builtin.
if command -v zoxide >/dev/null 2>&1; then
  if [ -n "${ZSH_VERSION:-}" ]; then eval "$(zoxide init zsh)"; else eval "$(zoxide init bash)"; fi
fi

if command -v eza >/dev/null 2>&1; then
  alias ls='eza'
  alias ll='eza -la --git'
  alias tree='eza --tree'
fi
command -v bat >/dev/null 2>&1 && alias cat='bat --paging=never'
command -v btop >/dev/null 2>&1 && alias top='btop'

# fif <pattern>: ripgrep, pick a hit with fzf (bat preview), open $EDITOR at that line.
fif() {
  [ $# -gt 0 ] || { echo "usage: fif <pattern>" >&2; return 1; }
  local sel file rest
  sel=$(rg --line-number --no-heading --color=never "$@" |
    fzf --delimiter : --preview 'bat --color=always --highlight-line {2} {1}') || return
  file=${sel%%:*}
  rest=${sel#*:}
  ${EDITOR:-vi} "+${rest%%:*}" "$file"
}
