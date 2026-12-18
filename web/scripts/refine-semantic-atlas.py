import os,sys
from pathlib import Path
sys.path.insert(0,str(Path('.cache/atlas-deps').resolve()))
os.environ['CUPY_CACHE_DIR']=str(Path('.cache/atlas-build/cupy').resolve())
os.environ['NUMBA_CACHE_DIR']=str(Path('.cache/atlas-build/numba').resolve())
os.environ['NUMBA_NUM_THREADS']='4'
os.environ['OPENBLAS_NUM_THREADS']='4'
os.environ['OMP_NUM_THREADS']='4'
import numpy as np

import gzip,json
from scipy.spatial import cKDTree
from sklearn.cluster import MiniBatchKMeans
r=Path('.cache/atlas-build')
g=json.loads(gzip.decompress((r/'geometry.gz').read_bytes()))
pos=np.array(g['coords'])[:,:3]
ref=np.load(r/'knn.npz')['neighbors'][:,1:11]
n=len(pos)
idx=np.arange(n)
def local(x):
    _, nn=cKDTree(x).query(x,k=21,workers=4)
    # Directed membership. Do not draw negatives from the ten closest vectors.
    same=(ref[:,:,None]==nn[:,None,:]).any(axis=1)
    print(round((same[:,1:11].sum()/(n*10)),5),flush=True)
    return nn,np.where((nn!=idx[:,None])&(~same),1,0)
v=np.zeros_like(pos)
nn,mask=local(pos)
step=cKDTree(pos).query(pos,k=[10])[0].clip(.008,.36)
for t in range(90):
    if t and t%10==0:nn,mask=local(pos)
    # Contrast positive pairs with hard spatial negatives. Symmetric updates
    # on both endpoints, relative to each anchor's own ten-neighbor radius.
    p=pos[ref]-pos[:,None];q=pos[nn]-pos[:,None]
    lp=np.linalg.norm(p,axis=2)+1e-9;lq=np.linalg.norm(q,axis=2)+1e-9
    threshold=.5*(np.partition(lq,10,axis=1)[:,10:11]+step*.85)
    gp=p/lp[:,:,None]*np.clip((lp/threshold-.70)*2,0,1)[:,:,None]
    gn=-q/lq[:,:,None]*(mask*np.clip((1.2-lq/threshold)*3,0,1))[:,:,None]
    grad=gp.sum(axis=1)+gn.sum(axis=1)
    for i in range(3):
        grad[:,i]-=np.bincount(ref.ravel(),weights=gp[:,:,i].ravel(),minlength=n)
        grad[:,i]-=np.bincount(nn.ravel(),weights=gn[:,:,i].ravel(),minlength=n)
    v=.54*v+grad/np.maximum(2,np.linalg.norm(grad,axis=1)[:,None])
    pos+=v*step*.15*(1-t/95)
local(pos)
g['coords']=np.column_stack((pos,np.array(g['coords'])[:,3:])).round(5).tolist()
g['clusters']=MiniBatchKMeans(n_clusters=64,random_state=42,n_init=3,batch_size=2048).fit_predict(pos).tolist()
(r/'refined.gz').write_bytes(gzip.compress(json.dumps(g,separators=(',',':')).encode(),compresslevel=6,mtime=0))
