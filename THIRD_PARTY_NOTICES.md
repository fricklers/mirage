# Third-Party Notices

Mirage's extension source is licensed under the MIT License in `LICENSE`. Managed filter-list
data is upstream material and is not relicensed under MIT. Mirage serves unmodified
copies of the sources below, including their original headers, separately from the extension package.
The extension reads the rules it supports and ignores the rest. `tests/fixtures/` holds short excerpts
of the same lists under the same terms.

## Figtree

- Source: https://github.com/erikdkennedy/figtree
- Attribution: The Figtree Project Authors
- License: SIL Open Font License 1.1, included as `fonts/OFL.txt`

## Public Suffix List

- Source: https://publicsuffix.org/list/public_suffix_list.dat
- Attribution: Mozilla Foundation and the Public Suffix List contributors
- License: Mozilla Public License 2.0, https://mozilla.org/MPL/2.0/
- Mirage changes: `lib/public-suffixes.js` holds only the ICANN rules with a dot, in ASCII form, and stays
  under the same license

## EasyList

- Source: https://easylist.to/easylist/easylist.txt
- Attribution: The EasyList authors (https://easylist.to/)
- License: GPL-3.0-or-later OR CC-BY-SA-3.0-or-later
- License details: https://easylist.to/pages/licence.html
- Mirage changes: none, except one comment line when an update was accepted by hand

Mirage distributes this list under the CC-BY-SA-3.0-or-later option.

## EasyPrivacy

- Source: https://easylist.to/easylist/easyprivacy.txt
- Attribution: The EasyList authors (https://easylist.to/)
- License: GPL-3.0-or-later OR CC-BY-SA-3.0-or-later
- License details: https://easylist.to/pages/licence.html
- Mirage changes: none, except one comment line when an update was accepted by hand

Mirage distributes this list under the CC-BY-SA-3.0-or-later option.
