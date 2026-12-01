import {describe,it,expect} from "vitest";
import {validLearnerSubject} from "../api/learnerSubject.js";
const tenantId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", directoryObjectId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
describe("verified tenant-qualified record keys",()=>{
  it("preserves legacy keys and verifies the exact tenant/subject pair",()=>{
    expect(validLearnerSubject({subject:"legacy-user",tenantId})).toBe(true);
    expect(validLearnerSubject({subject:tenantId+":"+directoryObjectId,tenantId,directoryObjectId})).toBe(true);
    expect(validLearnerSubject({subject:tenantId+":"+directoryObjectId,tenantId})).toBe(false);
    expect(validLearnerSubject({subject:directoryObjectId+":"+tenantId,tenantId,directoryObjectId})).toBe(false);
    expect(validLearnerSubject({subject:"course:injected",tenantId,directoryObjectId})).toBe(false);
    expect(validLearnerSubject({subject:tenantId+":"+directoryObjectId+":other",tenantId,directoryObjectId})).toBe(false);
  });
});
