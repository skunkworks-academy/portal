import {describe, expect, it} from "vitest";
import {courses} from "../api/catalogueBatch.mjs";
import {validateCataloguePreview} from "../src/catalogue-preview";

// Protocol-only tests using the configured course identifiers and an empty Dataverse result.
// No course records are inserted, invented or persisted.
const absent = () => ({
 id:"unit-test-reference", version:"unit-test-version", publicationEnabled:false,
 results:courses.map(c=>({...c,title:null,days:null,published:null,status:"absent"}))
});
describe("read-only catalogue response validation",()=>{
 it("accepts the complete explicit read-only absent-record response",()=>{
  expect(validateCataloguePreview(absent()).results.every(r=>r.title===null)).toBe(true);
 });
 it("rejects legacy or publication-enabled responses",()=>{
  const {publicationEnabled,...legacy}=absent();
  expect(()=>validateCataloguePreview(legacy)).toThrow();
  expect(()=>validateCataloguePreview({...absent(),publicationEnabled:true})).toThrow();
 });
 it("rejects partial and duplicate course sets",()=>{
  const preview=absent();
  expect(()=>validateCataloguePreview({...preview,results:preview.results.slice(1)})).toThrow();
  expect(()=>validateCataloguePreview({...preview,results:[preview.results[0],...preview.results.slice(0,3)]})).toThrow();
 });
 it("rejects an inconsistent verification or invented duration",()=>{
  const preview=absent();
  expect(()=>validateCataloguePreview({...preview,results:preview.results.map(r=>({...r,status:"verified"}))})).toThrow();
  expect(()=>validateCataloguePreview({...preview,results:preview.results.map(r=>({...r,days:0}))})).toThrow();
 });
});
