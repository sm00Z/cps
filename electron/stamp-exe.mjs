// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The sm00Z Authors
// Sets the program's icon and version information without Wine (resedit is pure JavaScript)
import * as ResEdit from "resedit";
import { readFileSync, writeFileSync } from "fs";
const [exePath, icoPath, version, name, about, build = "0"] = process.argv.slice(2);
const exe = ResEdit.NtExecutable.from(readFileSync(exePath), { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);
const ico = ResEdit.Data.IconFile.from(readFileSync(icoPath));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const ids = groups.length ? groups.map((g) => g.id) : [1];
for (const id of ids) ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, id, groups.find((g) => g.id === id)?.lang ?? 1033, ico.icons.map((i) => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
const [a, b, c] = version.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
vi.setFileVersion(a, b, c, +build, 1033);
vi.setProductVersion(a, b, c, +build, 1033);
vi.setStringValues({ lang: 1033, codepage: 1200 }, {
	FileDescription: about, ProductName: name, CompanyName: "sm00Z",
	LegalCopyright: "(c) 2026 The sm00Z Authors and the authors in NOTICE. GPL-3.0-or-later", OriginalFilename: `${name}.exe`, InternalName: name,
	FileVersion: version, ProductVersion: version,
});
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
writeFileSync(exePath, Buffer.from(exe.generate()));
console.log("stamped", exePath);
