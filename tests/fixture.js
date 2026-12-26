const z=require('node:zlib');
const num=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n>>>0);return b};
function block(name,bytes){
  const b=Buffer.concat([Buffer.from(name),bytes]);
  let crc=-1;
  for(const e of b){crc^=e;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
  return Buffer.concat([num(bytes.length),b,num(~crc)]);
}
module.exports=n=>{
  const data=[];
  for(let i=0;i<96;i++){
    data.push(0);
    for(let j=0;j<72;j++)data.push((n*37+i)%256,(n*59+j)%256,120+i);
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),block('IHDR',Buffer.concat([num(72),num(96),Buffer.from([8,2,0,0,0])])),block('IDAT',z.deflateSync(Buffer.from(data))),block('IEND',Buffer.alloc(0))]);
};
