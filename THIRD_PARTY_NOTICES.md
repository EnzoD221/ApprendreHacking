# Composants tiers

Le code de MonJeuHack est sous licence MIT (voir [LICENSE](LICENSE)), sauf les éléments ci-dessous, inclus dans le dépôt et soumis à leur propre licence. Les dépendances npm n'y figurent pas : elles ne sont pas versionnées ici et gardent chacune leur licence.

## Calculateur CVSS 4.0 (FIRST, Red Hat)

- Source : <https://github.com/RedHatProductSecurity/cvss-v4-calculator>
- Fichiers concernés : `packages/shared/src/cvss4.ts` et `packages/shared/src/cvss4-lookup.ts`
- Modifications : portage de JavaScript vers TypeScript, adaptation à MonJeuHack
- Licence : BSD 2 clauses (`BSD-2-Clause`)

```text
Copyright (c) 2023 FIRST.ORG, Inc., Red Hat, and contributors

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Polices IBM Plex Sans et IBM Plex Mono (IBM)

- Source : <https://github.com/IBM/plex>
- Fichiers concernés : `apps/web/src/app/fonts/*.woff2`
- Licence : SIL Open Font License 1.1, texte complet dans [apps/web/src/app/fonts/OFL.txt](apps/web/src/app/fonts/OFL.txt)
