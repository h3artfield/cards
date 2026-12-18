import os,sys
from pathlib import Path
sys.path.insert(0,str(Path('.cache/atlas-deps').resolve()))
os.environ['CUPY_CACHE_DIR']=str(Path('.cache/atlas-build/cupy').resolve())
os.environ['NUMBA_CACHE_DIR']=str(Path('.cache/atlas-build/numba').resolve())
os.environ['NUMBA_NUM_THREADS']='4'
os.environ['OPENBLAS_NUM_THREADS']='4'
os.environ['OMP_NUM_THREADS']='4'
import numpy as np, cupy as cp
print(cp.cuda.runtime.getDeviceProperties(0)['name'], cp.arange(8).sum(),flush=True)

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
# Exact float32 cosine against all cards. Tile the result to bound VRAM use.
(root/'terms.json').write_text(json.dumps(tags.tolist()+['text='+s for s in lex.get_feature_names_out().tolist()]),encoding='utf8')
X=cp.asarray(x.toarray())
N=21
neighbors=np.empty((n,N),np.int32)
dist=np.empty((n,N),np.float32)
for i in range(0,n,512):
    sim=X[i:i+512]@X.T
    j=cp.arange(len(sim))
    sim[j,j+i]=2
    subset=cp.argpartition(-sim,N,axis=1)[:,:N]
    order=cp.argsort(-sim[j[:,None],subset],axis=1)
    best=subset[j[:,None],order]
    neighbors[i:i+512]=cp.asnumpy(best)
    dist[i:i+512]=cp.asnumpy(cp.clip(1-sim[j[:,None],best],0,2))
    if i%8192==0: print("GPU rows",i)
assert np.all(neighbors[:,0]==np.arange(n))
del X,sim
cp.get_default_memory_pool().free_all_blocks()
# Compare GPU results to independent sparse CPU dot products, allowing ties.
sample=np.random.default_rng(42).choice(n,200,replace=False)
truth=np.sort(1-(x[sample]@x.T).toarray(),axis=1)[:,1:21]
print("Max GPU discrepancy",np.max(np.abs(dist[sample,1:]-truth)))
assert np.allclose(dist[sample,1:],truth,atol=2e-5)
np.savez(root/'knn.npz',neighbors=neighbors,dist=dist)
print('Fitting 3D UMAP on exact 15-neighbor graph')
from umap import UMAP
embedding=UMAP(n_components=3,metric="cosine",min_dist=.1,n_neighbors=15,random_state=42,init='random',n_epochs=180,
  precomputed_knn=(neighbors[:,:15].copy(),dist[:,:15].copy(),None),n_jobs=1).fit_transform(x)
print('New 3D vs new vector recall@10',recall(embedding,neighbors[:,1:]))
print('Old 3D vs new vector recall@10',recall(legacy,neighbors[:,1:]))
xy=PCA(n_components=2,svd_solver="arpack",random_state=42).fit_transform(x)
clusters=MiniBatchKMeans(n_clusters=64,random_state=42,n_init=3,batch_size=2048).fit_predict(embedding)
assert np.isfinite(embedding).all() and np.isfinite(xy).all()
print('3D bounds',np.ptp(embedding,axis=0),'2D bounds',np.ptp(xy,axis=0))
# Sparse quantized unit rows permit arbitrary pair comparisons on the server.
def store(name,content):
    raw=json.dumps(content,separators=(',',':')).encode()
    (root/name).write_bytes(gzip.compress(raw,compresslevel=6,mtime=0))
    print(name,hashlib.sha256(raw).hexdigest(),len(raw))
store('geometry.gz',dict(ids=ids,coords=np.column_stack((embedding,xy*20)).astype(float).round(5).tolist(),clusters=clusters.tolist()))
store('neighbors.gz',dict(index=neighbors[:,1:].tolist(),distances=(dist[:,1:]*1000000).round().astype(int).tolist()))
x.sort_indices()
store('features.gz',dict(ptr=x.indptr.tolist(),column=x.indices.tolist(),value=np.rint(x.data*1000000).astype(int).tolist()))
