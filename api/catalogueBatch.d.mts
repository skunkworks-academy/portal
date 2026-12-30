export const version: string
export function batch(token:string,write:boolean,title:string,days:string):Promise<Array<{code:string;title:string;days:number;vendor:string;status:'verified'|'absent'|'conflict';row:Record<string,unknown>}>>
