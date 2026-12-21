export function parseBuyerAddress(input:unknown) {
  if(input===null||typeof input!=="object"||Array.isArray(input))return null;
  const a=input as Record<string,unknown>;
  if(Object.keys(a).length!==7||typeof a.isDefault!=="boolean"||
     typeof a.postalCode!=="string"||!/^[1-9][0-9]{4}$/.test(a.postalCode))return null;
  const clean=(key:string,max:number)=>{
    const raw=a[key];
    if(typeof raw!=="string"||/[\p{Cc}\p{Cf}\p{Cs}]/u.test(raw))return null;
    const value=raw.trim().normalize("NFC");
    return value&&Array.from(value).length<=max?value:null;
  };
  const label=clean("label",40),recipient=clean("recipient",80),line=clean("line",180),
    district=clean("district",80),province=clean("province",80);
  return label&&recipient&&line&&district&&province?
    {label,recipient,line,district,province,postalCode:a.postalCode,isDefault:a.isDefault}:null;
}
