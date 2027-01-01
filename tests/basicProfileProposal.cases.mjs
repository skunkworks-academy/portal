import assert from "node:assert/strict";

// Shared synthetic cases run unchanged under Vitest and the offline Node harness.
export function registerBasicProfileProposalTests(test, api, AccountProfileController) {
  const { BASIC_PROFILE_FILE_LIMIT, parseBasicProfileProposal, validateBasicProfileProposal, createBasicProfileProposalReader, previewBasicProfileProposal, applyBasicProfileProposalToDraft } = api;
  const envelope = (profile = { displayName: "Alex Example" }) => ({ schemaVersion: "1.0.0", kind: "academy_basic_profile_proposal", status: "unverified_draft", profile });
  const proposal = profile => parseBasicProfileProposal(JSON.stringify(envelope(profile)));
  const original = () => ({ id: "synthetic-profile", displayName: "Alex Example", phone: "Existing phone", location: "Pretoria", bio: "Existing biography", portalRole: "Instructor" });
  const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
  const file = text => ({ size: new TextEncoder().encode(text).byteLength, text: async () => text });
  async function controllerFor(options = {}) {
    const writes = [];
    const controller = new AccountProfileController("synthetic-account", "Initial name", "Student", {
      load: options.load || (async () => original()),
      save: options.save || (async input => { writes.push({ ...input }); return { id: "synthetic-profile", ...input }; })
    }, options.storage);
    controller.start();
    await Promise.resolve();
    return { controller, writes };
  }

  test("accepts a strict versioned proposal, trims outer whitespace and freezes its values", () => {
    const source = envelope({ bio: "  A synthetic biography.  ", displayName: " Alex Example " });
    const before = JSON.stringify(source);
    const parsed = validateBasicProfileProposal(source);
    assert.equal(parsed.profile.displayName, "Alex Example");
    assert.equal(parsed.profile.bio, "A synthetic biography.");
    assert.equal(parsed.profile.location, undefined);
    assert.ok(Object.isFrozen(parsed));
    assert.ok(Object.isFrozen(parsed.profile));
    assert.equal(JSON.stringify(source), before);
  });

  test("rejects invalid JSON and all non-object envelope shapes", () => {
    for (const text of ["", "{", "null", "[]", "true", "7", '"draft"']) assert.throws(() => parseBasicProfileProposal(text));
  });

  test("requires every exact envelope key and rejects unsupported versions, kinds and statuses", () => {
    for (const key of ["schemaVersion", "kind", "status", "profile"]) {
      const value = envelope(); delete value[key];
      assert.throws(() => validateBasicProfileProposal(value));
    }
    for (const [key, value] of [["schemaVersion", "2.0.0"], ["schemaVersion", 1], ["kind", "review_export"], ["status", "verified"], ["status", "approved"]]) {
      assert.throws(() => validateBasicProfileProposal({ ...envelope(), [key]: value }));
    }
  });

  test("rejects account identifiers, permissions and evidence in either object", () => {
    for (const key of ["email", "oid", "tenantId", "owner", "roles", "portalRole", "phone", "scores", "evidence", "source", "digest", "constructor", "__proto__"]) {
      const top = JSON.parse(JSON.stringify(envelope()).slice(0, -1) + `,${JSON.stringify(key)}:"unsupported"}`);
      const nested = JSON.parse(JSON.stringify(envelope({ displayName: "Alex" })).replace('"displayName":"Alex"', `"displayName":"Alex",${JSON.stringify(key)}:"unsupported"`));
      assert.throws(() => validateBasicProfileProposal(top), key);
      assert.throws(() => validateBasicProfileProposal(nested), key);
    }
    assert.equal({}.polluted, undefined);
  });

  test("requires at least one non-empty string and does not accept clearing values", () => {
    for (const profile of [null, [], {}, "text", { displayName: "" }, { location: "  \n\t" }, { bio: null }, { bio: 1 }, { bio: {} }, { bio: [] }, { bio: false }, { displayName: "Alex", bio: "" }]) {
      assert.throws(() => validateBasicProfileProposal(envelope(profile)));
    }
    for (const field of ["displayName", "location", "bio"]) assert.equal(proposal({ [field]: "Value" }).profile[field], "Value");
  });

  test("rejects symbols, non-enumerable keys and accessors without evaluating getters", () => {
    for (const nested of [false, true]) {
      for (const descriptor of [
        { key: Symbol("unknown"), value: { value: "hidden", enumerable: true } },
        { key: "hidden", value: { value: "hidden", enumerable: false } }
      ]) {
        const source = envelope();
        Object.defineProperty(nested ? source.profile : source, descriptor.key, descriptor.value);
        assert.throws(() => validateBasicProfileProposal(source));
      }
      let reads = 0;
      const source = envelope();
      Object.defineProperty(nested ? source.profile : source, nested ? "displayName" : "status", {
        enumerable: true, get() { reads++; return nested ? "Alex" : "unverified_draft"; }
      });
      assert.throws(() => validateBasicProfileProposal(source));
      assert.equal(reads, 0);
    }
  });

  test("enforces the current form's 200/200/4000 character limits", () => {
    for (const [field, limit] of [["displayName", 200], ["location", 200], ["bio", 4000]]) {
      assert.equal(proposal({ [field]: "x".repeat(limit) }).profile[field].length, limit);
      assert.throws(() => proposal({ [field]: "x".repeat(limit + 1) }), /character import limit/);
    }
    assert.equal(proposal({ displayName: "😀".repeat(100) }).profile.displayName.length, 200);
    assert.throws(() => proposal({ displayName: "😀".repeat(101) }), /character import limit/);
  });

  test("rejects internal CR and LF in single-line name and location proposals", () => {
    for (const [field, label] of [["displayName", "Display name"], ["location", "Location"]]) {
      for (const lineBreak of ["\r", "\n", "\r\n", "\n\r"]) {
        assert.throws(() => proposal({ [field]: `Alex${lineBreak}Example` }), { message: `${label} must be a single line.` });
      }
      assert.equal(proposal({ [field]: " \r\nAlex Example\r\n " }).profile[field], "Alex Example");
    }
  });

  test("preserves internal CR and LF in multiline biography proposals", () => {
    for (const lineBreak of ["\r", "\n", "\r\n", "\n\r"]) {
      const bio = `First paragraph.${lineBreak}Second paragraph.`;
      const parsed = proposal({ bio });
      assert.equal(parsed.profile.bio, bio);
      assert.equal(previewBasicProfileProposal(parsed, original())[0].proposed, bio);
    }
  });

  test("bounds UTF-8 text independently of the reported file size", async () => {
    const text = JSON.stringify(envelope()) + " ".repeat(BASIC_PROFILE_FILE_LIMIT);
    assert.throws(() => parseBasicProfileProposal(text), /32 KiB/);
    assert.throws(() => parseBasicProfileProposal("😀".repeat(BASIC_PROFILE_FILE_LIMIT / 2)), /32 KiB/);
    await assert.rejects(createBasicProfileProposalReader().read({ size: 1, text: async () => text }), /32 KiB/);
  });

  test("rejects an oversized file before reading it", async () => {
    let calls = 0;
    await assert.rejects(createBasicProfileProposalReader().read({ size: BASIC_PROFILE_FILE_LIMIT + 1, text: async () => { calls++; return ""; } }), /32 KiB/);
    assert.equal(calls, 0);
  });

  test("cancels delayed successful reads without publishing their proposal", async () => {
    const pending = deferred(), reader = createBasicProfileProposalReader();
    const result = reader.read({ size: 50, text: () => pending.promise });
    reader.cancel(); pending.resolve(JSON.stringify(envelope()));
    assert.equal(await result, null);
    assert.equal((await reader.read(file(JSON.stringify(envelope({ location: "Durban" }))))).profile.location, "Durban");
  });

  test("cancels delayed file errors after discard or a lifecycle change", async () => {
    const pending = deferred(), reader = createBasicProfileProposalReader();
    const result = reader.read({ size: 50, text: () => pending.promise });
    reader.cancel(); pending.reject(new Error("Old file failed"));
    assert.equal(await result, null);
  });

  test("only the latest file can produce a preview even if reads finish out of order", async () => {
    const pending = deferred(), reader = createBasicProfileProposalReader();
    const first = reader.read({ size: 50, text: () => pending.promise });
    const second = await reader.read(file(JSON.stringify(envelope({ bio: "Latest proposal" }))));
    pending.resolve(JSON.stringify(envelope({ bio: "Stale proposal" })));
    assert.equal(await first, null);
    assert.equal(second.profile.bio, "Latest proposal");
  });

  test("a rejected replacement file invalidates an earlier pending read", async () => {
    const pending = deferred(), reader = createBasicProfileProposalReader();
    const first = reader.read({ size: 50, text: () => pending.promise });
    await assert.rejects(reader.read(file("invalid JSON")), /not valid JSON/);
    pending.resolve(JSON.stringify(envelope()));
    assert.equal(await first, null);
  });

  test("previews only supplied fields in a fixed order without changing either input", () => {
    const current = original();
    const source = proposal({ bio: "<img src=x onerror=alert(1)>", displayName: current.displayName });
    const before = JSON.stringify(current);
    const rows = previewBasicProfileProposal(source, current);
    assert.deepEqual(rows.map(row => row.field), ["displayName", "bio"]);
    assert.equal(rows[0].changed, false);
    assert.equal(rows[1].current, "Existing biography");
    assert.equal(rows[1].proposed, "<img src=x onerror=alert(1)>");
    assert.equal(rows[1].changed, true);
    assert.equal(JSON.stringify(current), before);
    assert.equal(source.profile.location, undefined);
  });

  test("apply edits only proposed fields; the existing explicit Save sends the unchanged server role", async () => {
    const { controller, writes } = await controllerFor();
    controller.edit("location", "Unsaved current location");
    assert.equal(applyBasicProfileProposalToDraft(controller, proposal({ bio: "Proposed biography" })), 1);
    const state = controller.getSnapshot();
    assert.deepEqual(state.fields, { displayName: "Alex Example", phone: "Existing phone", location: "Unsaved current location", bio: "Proposed biography" });
    assert.equal(state.dirty, true);
    assert.equal(writes.length, 0);
    await controller.save();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].portalRole, "Instructor");
    assert.equal(writes[0].phone, "Existing phone");
    assert.equal(writes[0].location, "Unsaved current location");
    controller.dispose();
  });

  test("an unchanged proposal does not dirty the form or create a save", async () => {
    const { controller, writes } = await controllerFor();
    assert.equal(applyBasicProfileProposalToDraft(controller, proposal({ displayName: "Alex Example" })), 0);
    assert.equal(controller.getSnapshot().dirty, false);
    assert.equal(writes.length, 0);
    controller.dispose();
  });

  test("failed validation leaves the controller and service untouched", async () => {
    const { controller, writes } = await controllerFor();
    const before = controller.getSnapshot();
    assert.throws(() => applyBasicProfileProposalToDraft(controller, envelope({ bio: "Valid", phone: "Forbidden" })));
    assert.equal(controller.getSnapshot(), before);
    assert.equal(writes.length, 0);
    controller.dispose();
  });

  test("apply is blocked before loading and after a failed profile load", async () => {
    const pending = deferred();
    const { controller, writes } = await controllerFor({ load: () => pending.promise });
    assert.throws(() => applyBasicProfileProposalToDraft(controller, proposal({ bio: "Draft" })), /loaded/);
    pending.reject(new Error("Synthetic unavailable service")); await Promise.resolve();
    assert.equal(controller.getSnapshot().ready, false);
    assert.throws(() => applyBasicProfileProposalToDraft(controller, proposal({ bio: "Draft" })), /loaded/);
    assert.equal(writes.length, 0);
    controller.dispose();
  });

  test("apply is blocked during a later reload even when ready was previously true", async () => {
    let pending;
    const { controller } = await controllerFor({ load: () => pending ? pending.promise : Promise.resolve(original()) });
    pending = deferred(); const loading = controller.load();
    assert.equal(controller.getSnapshot().ready, true);
    assert.equal(controller.getSnapshot().loading, true);
    assert.throws(() => applyBasicProfileProposalToDraft(controller, proposal({ bio: "Draft" })), /loaded/);
    pending.resolve(original()); await loading;
    assert.equal(controller.getSnapshot().fields.bio, "Existing biography");
    controller.dispose();
  });

  test("apply is blocked while the existing Save is in progress", async () => {
    const pending = deferred(); let input;
    const { controller } = await controllerFor({ save: value => { input = value; return pending.promise; } });
    controller.edit("bio", "Earlier edit"); const saving = controller.save();
    assert.equal(controller.getSnapshot().saving, true);
    assert.throws(() => applyBasicProfileProposalToDraft(controller, proposal({ bio: "Later proposal" })), /save/);
    assert.equal(controller.getSnapshot().fields.bio, "Earlier edit");
    pending.resolve({ id: "synthetic-profile", ...input }); await saving;
    controller.dispose();
  });

  test("applying still works as an unsaved in-memory draft when existing draft storage is blocked", async () => {
    const storage = { getItem() { throw new Error("Blocked"); }, setItem() { throw new Error("Blocked"); }, removeItem() { throw new Error("Blocked"); } };
    const { controller, writes } = await controllerFor({ storage });
    assert.equal(applyBasicProfileProposalToDraft(controller, proposal({ location: "Cape Town" })), 1);
    assert.equal(controller.getSnapshot().draftStored, false);
    assert.equal(controller.getSnapshot().dirty, true);
    assert.equal(controller.getSnapshot().fields.location, "Cape Town");
    assert.equal(writes.length, 0);
    controller.dispose();
  });
}
