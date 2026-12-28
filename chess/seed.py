import sqlite3,json,base64,sys
b=lambda o:base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
uid='user-Ana'; pid='a'*24
tok=b({'alg':'HS256','typ':'JWT'})+'.'+b({'user_id':uid,'_id':uid,'profile':pid,'iat':1797000000,'exp':2000000000})+'.dGVzdC1vbmx5LW5vdC1yZWFs'
user={'_id':uid,'user_id':uid,'firstName':'Ana','surname':'Test','email':'test.user@example.com','profile':pid,'profilePic':'','accessToken':tok}
c=sqlite3.connect(sys.argv[1])
for k,v in {'user':json.dumps(user),'authToken':tok,'@app_theme':(sys.argv[2] if len(sys.argv)>2 else 'dark')}.items(): c.execute('insert or replace into catalystLocalStorage values(?,?)',(k,v))
c.commit(); print('seeded',[r[0] for r in c.execute('select key from catalystLocalStorage')])
