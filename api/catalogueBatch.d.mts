export const version: string
export const courses: Array<{code:string;expectedTitle:string;vendor:string}>
export function validateSchema(meta:unknown):void
export function batch(token:string):Promise<Array<{code:string;expectedTitle:string;title:string|null;days:null;vendor:string;published:boolean|null;status:'verified'|'absent'|'conflict'}>>
