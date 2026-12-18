const fs=require("node:fs");
const dir='data/milestones/catalog-shadow/';
for(const [k,v] of Object.entries({geometry:'refined',neighbors:'neighbors',features:'features'}))fs.copyFileSync('.cache/atlas-build/'+v+'.gz',dir+'professor-v2-'+k+'.gz')
fs.writeFileSync(dir+'professor-v2-terms.gz',require('zlib').gzipSync(fs.readFileSync('.cache/atlas-build/terms.json')))
