import { afterEach, describe, expect, it, vi } from 'vitest'
import { batch, validateSchema } from '../api/catalogueBatch.mjs'

// Field names/types and alternate key observed in production metadata.
const schema={EntitySetName:'sw_academycourses',Keys:[{EntityKeyIndexStatus:'Active',KeyAttributes:['sw_sourcekey']}],Attributes:Object.entries({sw_code:'String',sw_vendorkey:'String',sw_ispublished:'Boolean',sw_name:'String',sw_sourcekey:'String'}).map(([LogicalName,AttributeType])=>({LogicalName,AttributeType,IsValidForRead:true}))}
afterEach(()=>vi.unstubAllGlobals())
describe('Academy Publish read-only preview',()=>{
 it('validates the observed production schema without requiring an invented duration',()=>{
  expect(()=>validateSchema(schema)).not.toThrow()
  expect(()=>validateSchema({...schema,Keys:[]})).toThrow('schema')
  expect(()=>validateSchema({...schema,Attributes:schema.Attributes.filter(a=>a.LogicalName!=='sw_name')})).toThrow('schema')
 })
 it('uses GET only and does not manufacture records when the result set is empty',async()=>{
  const fetcher=vi.fn(async(url:string,init:RequestInit)=>{
   expect(init.method).toBe('GET')
   expect(new URL(url).origin).toBe('https://sw.crm14.dynamics.com')
   return new Response(JSON.stringify(url.includes('EntityDefinitions')?schema:{value:[]}),{status:200})
  })
  vi.stubGlobal('fetch',fetcher)
  const result=await batch('unit-test-placeholder')
  expect(fetcher).toHaveBeenCalledTimes(5)
  expect(result).toHaveLength(4)
  expect(result.every(r=>r.status==='absent'&&r.title===null&&r.days===null&&r.published===null)).toBe(true)
 })
})
