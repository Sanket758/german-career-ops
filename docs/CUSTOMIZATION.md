# Customization

German Career Ops uses checked-in examples as starting points and local user-owned files for personal settings.

- Copy `config/profile.example.yml` to `config/profile.yml` for role preferences and evaluation context.
- Copy `templates/portals.example.yml` to `portals.yml` to choose job sources and search terms.
- Configure a resume source using `config/resume-source.example.yml` when needed.
- Add resume facts and evidence to the user-owned files described in [resume/README.md](../resume/README.md).
- Adapt prompt behavior in the relevant files under `modes/` when desired.

Keep personal identity and experience in ignored or untracked local configuration. Do not put candidate facts in shared modes, examples, or documentation. Check [Data Contract](DATA_CONTRACT.md) for data ownership and [Security](SECURITY.md) for credential handling.
