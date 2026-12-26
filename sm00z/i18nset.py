# SPDX-License-Identifier: MIT
# Copyright (c) 2026 The sm00Z Authors
import json,re,sys,glob
FILES=['codeplug/index.html']+[f for f in sorted(glob.glob('*/codeplug/index.html')) if 'id="i18n"' in open(f,encoding='utf-8').read()]
def set_keys(keys, force=()):
    """keys: {key: english}. New keys get English everywhere; keys in force are overwritten in every language."""
    for f in FILES:
        s=open(f,encoding='utf-8').read()
        m=re.search(r'(<script type="application/json" id="i18n">)(.*?)(</script>)', s, re.S)
        d=json.loads(m.group(2))
        en = f=='codeplug/index.html'
        for k,v in keys.items():
            if en or k not in d or k in force:
                d[k]=v
        js=json.dumps(d,ensure_ascii=False,separators=(',',':')).replace('</','<\\/')
        s=s[:m.start(2)]+js+s[m.end(2):]
        open(f,'w',encoding='utf-8',newline='\n').write(s)
    print('updated',len(FILES))
if __name__=='__main__':
    keys=json.loads(open(sys.argv[1]).read()); force=sys.argv[2].split(',') if len(sys.argv)>2 else ()
    set_keys(keys,force)
