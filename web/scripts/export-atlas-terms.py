import os,sys
from pathlib import Path
sys.path.insert(0,str(Path('.cache/atlas-deps').resolve()))
os.environ['CUPY_CACHE_DIR']=str(Path('.cache/atlas-build/cupy').resolve())
os.environ['NUMBA_CACHE_DIR']=str(Path('.cache/atlas-build/numba').resolve())
os.environ['NUMBA_NUM_THREADS']='4'
os.environ['OPENBLAS_NUM_THREADS']='4'
os.environ['OMP_NUM_THREADS']='4'
import numpy as np

import json,gzip,hashlib
from scipy.sparse import hstack
from scipy.spatial import cKDTree
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize
from sklearn.cluster import MiniBatchKMeans
from sklearn.decomposition import PCA
root=Path('.cache/atlas-build')
rows=[json.loads(l) for l in (root/'points.jsonl').read_text(encoding='utf8').splitlines()]
n=len(rows)
ids=[r["id"] for r in rows]
idx={id:i for i,id in enumerate(ids)}
legacy=np.array([r['xyz'] for r in rows])
with gzip.open('data/milestones/catalog-shadow/catalog-semantic-visualization-v1-neighbors.jsonl.gz','rt',encoding='utf8') as file:
    old=[json.loads(line) for line in file if line.strip()]
orig=len(old)
oldtop=np.zeros((orig,20),np.int32)
for r in old:oldtop[idx[r['oracleId']]]=[idx[p['oracleId']] for p in r['neighbors']][:20]
def recall(xyz,ref,k=10):
    tree=cKDTree(xyz)
    near=tree.query(xyz,k=k+1,workers=4)[1]
    return round(float(np.mean([len((set(nn)-{i})&set(ref[i,:k]))/k for i,nn in enumerate(near)])),5)
print("Old 3D vs stored neighbor recall@10",recall(legacy[:orig],oldtop))
def fields(row):
    return [k+'='+str(x) for k,v in row["groups"].items() for x in v]
struct=TfidfVectorizer(analyzer=fields,binary=True,dtype=np.float32,min_df=2)
a=struct.fit_transform(rows)
tags=struct.get_feature_names_out()
# Avoid redundant counts of common spell types and colors dominating the score.
weights={'color':.35,'mv':.28,'type':.65,'tribe':.68,'uses':1.25,'makes':.95,'gate':1.7,'engine':2.05,'mana':1.35,'outcome':1.65,'role':1.2,'relay':1.1,'zone':.6}
a=normalize(a.multiply(np.array([weights.get(t.split('=')[0],1) for t in tags],np.float32)))
lex=TfidfVectorizer(ngram_range=(1,2),lowercase=False,sublinear_tf=True,min_df=5,max_df=.45,max_features=4096,dtype=np.float32)
b=lex.fit_transform([r['clean'] for r in rows])
x=normalize(hstack([a*np.sqrt(.64),b*np.sqrt(.36)],dtype=np.float32)).tocsr()
print("Feature matrix",x.shape,x.nnz,"empty",sum(x.getnnz(axis=1)==0))
if min(x.getnnz(axis=1))==0:raise ValueError("empty feature row")
x.sort_indices()
features=json.loads(gzip.decompress((root/'features.gz').read_bytes()))
assert np.array_equal(x.indices,features["column"])
assert np.array_equal(np.rint(x.data*1000000).astype(int),features["value"])
labels=tags.tolist()+['text='+s for s in lex.get_feature_names_out().tolist()]
(root/'terms.json').write_text(json.dumps(labels),encoding='utf8')
print(len(labels))