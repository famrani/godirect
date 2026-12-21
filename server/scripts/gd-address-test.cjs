const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const strip=require('node:module').stripTypeScriptTypes;
const js=strip(read('../src/app/services/gd-postcodes.ts').replace(/^export /gm,'').replace(/^import .*$/gm,''));
const {ok,towns}=Function('gunzipSync',js+'; return {ok:gdPostalOk,towns:gdTowns}')(require('node:zlib').gunzipSync);
for(const [postcode,city,expected] of [['06330','Calais',false],['06330','Roquefort-les-Pins',true],['06330','roquefort les pins',true],['62100','Calais',true],['75001','Paris',true],['06000','Nice',true],['06600','Antibes',true],['06160','Juan-les-Pins',true],['99999','Nice',false],['6330','Roquefort-les-Pins',false],['','Calais',false],['62100','',false],['13001','Marseille',true],['69001','Lyon',true],['97400','Saint-Denis',true]]){
 for(const listing of [true,false])assert.equal(ok({postcode,city,country:'France'},listing),expected,postcode+' '+city);
}
assert.ok(ok({}));assert.ok(ok({country:'Italie',city:'Roma',postcode:'00100'}));
assert.ok(!ok({city:'Calais',postcode:'06330'}));assert.ok(!ok({address:'Rue du port'}));
assert.ok(Object.keys(towns('83440')).length>1);
assert.ok(read('../src/app/services/account-access.service.ts').includes('gdPostalOk({...old,...input})'));
assert.ok(read('../src/app/services/listing-billing.service.ts').includes('gdPostalOk(value.location'));
console.log('PASS Focus 7 — contrôles locaux, communes partagées, arrondissements, outre-mer, étranger.');
