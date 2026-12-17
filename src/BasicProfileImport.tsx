import { useEffect, useMemo, useRef, useState } from "react";
import type { AccountProfileController, ProfileState } from "./account-profile";
import { applyBasicProfileProposalToDraft, createBasicProfileProposalReader, previewBasicProfileProposal, type BasicProfileProposal, type ProposalFile } from "./basic-profile-proposal";

type Props = { controller: AccountProfileController; state: ProfileState; accountLabel: string };
type ImportState = { owner: AccountProfileController; proposal: BasicProfileProposal | null; reading: boolean; error: string; notice: string };
const empty = (owner: AccountProfileController): ImportState => ({ owner, proposal: null, reading: false, error: "", notice: "" });

export function BasicProfileImport({ controller, state, accountLabel }: Props) {
  const session = useMemo(() => ({ reader: createBasicProfileProposalReader(), active: false, revision: 0 }), [controller]);
  const [pending, setPending] = useState<ImportState>(() => empty(controller));
  const fileInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const restoreFocus = useRef(false);
  // Hide old account content immediately, including before effect cleanup runs.
  const current = pending.owner === controller ? pending : empty(controller);
  useEffect(() => {
    session.active = true;
    setPending(empty(controller));
    return () => { session.active = false; session.revision++; session.reader.cancel(); restoreFocus.current = false; };
  }, [controller, session]);
  useEffect(() => {
    if (restoreFocus.current && pending.owner === controller && !pending.reading) {
      restoreFocus.current = false;
      if (fileInput.current && !fileInput.current.disabled) fileInput.current.focus();
      else heading.current?.focus();
    }
  }, [controller, pending]);
  const unavailable = !state.ready || state.loading || state.saving;
  const rows = current.proposal ? previewBasicProfileProposal(current.proposal, state.fields) : [];
  const changed = rows.some(row => row.changed);

  async function chooseFile(file: ProposalFile) {
    const latest = controller.getSnapshot();
    if (!session.active || !latest.ready || latest.loading || latest.saving) return;
    const request = ++session.revision;
    setPending({ ...empty(controller), reading: true });
    try {
      const proposal = await session.reader.read(file);
      if (session.active && request === session.revision && proposal) setPending({ ...empty(controller), proposal, notice: "Proposal ready to review. Your form is unchanged." });
    } catch (error) {
      if (session.active && request === session.revision) setPending({ ...empty(controller), error: error instanceof Error ? error.message : "The selected proposal could not be read." });
    }
  }

  function discard() {
    session.revision++;
    session.reader.cancel();
    restoreFocus.current = true;
    setPending({ ...empty(controller), notice: "Proposal discarded. Your form is unchanged." });
  }

  function apply() {
    if (!session.active || pending.owner !== controller || !current.proposal) return;
    try {
      const count = applyBasicProfileProposalToDraft(controller, current.proposal);
      session.revision++;
      session.reader.cancel();
      restoreFocus.current = true;
      setPending({ ...empty(controller), notice: count ? "Proposal applied to your form. Review the details below, then choose Save profile to save them to your Academy account." : "These proposed values already match your form. Nothing was changed." });
    } catch (error) {
      setPending({ ...current, error: error instanceof Error ? error.message : "The proposal could not be applied." });
    }
  }

  return <section className="account-import" aria-labelledby="profile-import-title">
    <h3 id="profile-import-title" ref={heading} tabIndex={-1}>Review a profile proposal</h3>
    <p className="account-note" id="profile-import-help">Choose a basic profile proposal JSON file (up to 32 KiB). Review its display name, location or bio before applying it to this form. A file does not verify its author or who it belongs to. Fields omitted from the file keep their current values.</p>
    <p className="account-note">Selected Microsoft account: <strong>{accountLabel}</strong></p>
    <label>Choose proposal file<input ref={fileInput} type="file" accept=".json,application/json" aria-describedby="profile-import-help profile-import-availability" disabled={unavailable || current.reading} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) void chooseFile(file);
    }} /></label>
    <p className="account-note" id="profile-import-availability">{!state.ready || state.loading ? "Load your saved profile before reviewing a proposal." : state.saving ? "Wait until the current save has finished." : "Choosing a file creates a preview. Apply to form updates your existing account draft; only Save profile sends it to your Academy account."}</p>
    {current.reading && <p role="status">Reading proposal…</p>}
    {current.error && <p className="account-error" role="alert">{current.error}</p>}
    {current.proposal && <div className="account-import-preview">
      <h4>Unverified draft · pending your review</h4>
      <p className="account-note">Compare each proposed value with your current form, including any unsaved edits. Confirm these details are appropriate for the selected account before applying.</p>
      {rows.map(row => <section className="account-import-field" key={row.field} aria-label={`${row.label} comparison`}>
        <h5>{row.label}{!row.changed && <span> · unchanged</span>}</h5>
        <dl>
          <div><dt>Current form</dt><dd>{row.current || "No value entered"}</dd></div>
          <div><dt>Proposed value</dt><dd>{row.proposed}</dd></div>
        </dl>
      </section>)}
      <button type="button" className="account-primary" onClick={apply} disabled={unavailable || !changed}>Apply to form</button>
      {!changed && <p className="account-note">All proposed values already match your form.</p>}
    </div>}
    {(current.proposal || current.reading) && <button type="button" className="account-import-discard" onClick={discard}>Discard proposal</button>}
    <p className="account-status" role="status">{current.notice}</p>
  </section>;
}
