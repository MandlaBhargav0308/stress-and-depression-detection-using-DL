"""Offline Surface export. Only the selected heads, features and frozen layers."""
from pathlib import Path
import hashlib, json, os, struct, sys
os.environ.update(HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1',TOKENIZERS_PARALLELISM='false')
import numpy as np
from safetensors import safe_open
HERE=Path(__file__).resolve().parent
CACHE=Path(os.environ['LOCALAPPDATA'])/'SignalLab'/'tuning'
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def compact(obj):return json.dumps(obj,separators=(',',':'),allow_nan=False).encode()
def sha(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()[:12]
def main():
    candidates=sorted(CACHE.glob('*/results.json'),key=lambda p:p.stat().st_mtime,reverse=True)
    if not candidates:raise SystemExit('No completed run was found. Run Start-Lab.cmd on the Surface first.')
    if len(candidates)>1:
        for i,f in enumerate(candidates):
            print(i+1,f.parent.name,'review scores',*[round(m['review']['candidate']['macro_f1'],4) for m in read(f)['models'].values()])
        n=int(input('Select run number (Enter for most recent) > ') or '1')-1
        if not 0<=n<len(candidates):raise SystemExit('Invalid selection')
    else:n=0
    base=candidates[n].parent
    weights=Path(read(CACHE/'last.json')['dir'])/'weights'
    if not weights.exists():weights=Path(input('Path to your weights folder > ').strip().strip('"'))
    report=read(base/'results.json')
    print('Exporting tuned run',base.name)
    from sklearn.feature_extraction.text import TfidfVectorizer
    from scipy.sparse import csr_matrix,hstack
    from sklearn.preprocessing import normalize
    import torch
    from torch.nn.utils.rnn import pack_padded_sequence,pad_packed_sequence
    from transformers import AutoModelForSequenceClassification,AutoTokenizer
    torch.set_num_threads(2)
    test='the bus reached the station before lunch today'
    names=['svm','bilstm','distilbert']
    model={'features':read(base/'features.json'),'heads':{},'probe':test}
    pairs=[]
    for i,(terms,idf) in enumerate(model['features']):
        v=TfidfVectorizer(analyzer='char_wb' if i else 'word',ngram_range=(3,5) if i else (1,2),
                          sublinear_tf=True,token_pattern=None if i else r'(?u)\b\w+\b',vocabulary={t:j for j,t in enumerate(terms)})
        v.fit(['placeholder']);v.idf_=np.asarray(idf);pairs.append(v.transform([test]))
    summary={}
    tmp=HERE/'SignalLab.slpack.partial'
    with tmp.open('wb') as out:
        out.write(bytes(65536))
        sections={}
        for name in names:
            print('Packing',name,flush=True)
            with np.load(base/(name+'.npz'),allow_pickle=False) as a:
                coef,bias,ratio,scale=a['coef'],a['bias'],float(a['ratio']),float(a['scale'])
            stats=report['models'][name]
            summary[name]={s:{k:stats[s]['candidate'][k] for k in ['matrix','n','macro_f1','accuracy','recall','support']} for s in ['review','short_review','challenge','probes']}
            blocks=[pairs[0]]
            if ratio:blocks.append(pairs[1]*ratio)
            if name!='svm':
                d=weights/name
                p=d/'model.safetensors'
                if sha(p)!={'bilstm':'46f994464707','distilbert':'1d7992b85394'}[name]:
                    raise ValueError('Wrong encoder files. Use the Dell bundle used for your tuning run.')
                with safe_open(p,framework='pt',device='cpu') as f:
                    tensors={k:f.get_tensor(k) for k in f.keys() if not k.startswith(('fc.','classifier.'))}
                if name=='bilstm':
                    vocab=read(d/'vocab.json')
                    lstm=torch.nn.LSTM(128,128,bidirectional=True,batch_first=True)
                    lstm.load_state_dict({k[5:]:v for k,v in tensors.items() if k.startswith('lstm.')})
                    lstm.eval()
                    with torch.inference_mode():
                        seq=tensors['embedding.weight'][[vocab.get(w,1) for w in test.split()]].unsqueeze(0)
                        enc=lstm(seq)[0].mean(1).numpy()
                else:
                    tok=AutoTokenizer.from_pretrained(str(d),local_files_only=True)
                    vocab=tok.get_vocab()
                    net=AutoModelForSequenceClassification.from_pretrained(str(d),local_files_only=True,use_safetensors=True).eval()
                    with torch.inference_mode():
                        vals=net.distilbert(**tok(test,return_tensors='pt',return_token_type_ids=False)).last_hidden_state[:,0]
                        enc=torch.relu(net.pre_classifier(vals)).numpy()
                    del net
                blocks.append(csr_matrix(normalize(enc))*scale)
                start=out.tell()
                directory={}
                for k,t in tensors.items():
                    if 'position_ids' in k:continue
                    arr=t.detach().cpu().float().numpy().astype('<f4',copy=False)
                    key=k.removeprefix('distilbert.')
                    directory[key]=[out.tell()-start,list(arr.shape)]
                    out.write(arr.tobytes())
                sections[name]=[start,out.tell()-start]
                model[name]=dict(vocabulary=vocab,tensors=directory)
            expected=(normalize(hstack(blocks,format='csr'))@coef.T+bias)[0].tolist()
            model['heads'][name]=dict(coef=coef.tolist(),bias=bias.tolist(),ratio=ratio,scale=scale,expected=expected)
        start=out.tell();out.write(compact(model));sections['main']=[start,out.tell()-start]
        meta=dict(format='SLP1',sections=sections,summary=summary,size=out.tell())
        header=compact(meta)
        if len(header)>65531:raise ValueError('Invalid manifest')
        out.seek(0);out.write(struct.pack('<I',len(header)));out.write(header)
    target=HERE/'SignalLab.slpack'
    os.replace(tmp,target)
    print('Ready for private import:',target)
    print('This file includes learned vocabulary, tuned layers and encoder weights. Keep it private.')
    print('The app will verify a sample against Python for each model before use.')
if __name__=='__main__':main()
