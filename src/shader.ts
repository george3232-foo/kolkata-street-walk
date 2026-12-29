// Frozen sun-space visibility for static buildings and foliage. Map Blender X,Y,Z to web X,Z,-Y.
export const shadowVertex = `
void main(){
 vec4 p=vec4(position,1.);
 #ifdef USE_INSTANCING
 p=instanceMatrix*p;
 #endif
 p=modelMatrix*p;
 gl_Position=vec4((p.x+.062*p.y)/8.,(-p.z-1.244*p.y-22.)/67.,1.-(p.y+2.)/12.,1.);
}`;
export const shadowFragment = `void main(){ gl_FragColor=vec4(1.-gl_FragCoord.z,0.,0.,1.); }`;
const grade = `
precision highp sampler3D;
uniform sampler3D grade;
vec3 displayRGB(vec3 c){
 vec3 uv=(log2(max(c,vec3(.00003051757)))+15.)/21.;
 return texture(grade,(clamp(uv,0.,1.)*47.+.5)/48.).rgb;
}
vec3 skyLight(vec3 d){return 3.58*mix(vec3(.203,.398,.864),vec3(.635,.794,.974),clamp((.98-d.y)/1.09,0.,1.));}
`;
export const skyVert = `varying vec3 ray;
void main(){ray=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}`;
export const skyFrag =
  grade + `varying vec3 ray;void main(){gl_FragColor=vec4(displayRGB(skyLight(normalize(ray))),1.);}`;
export const vertex = `
attribute vec4 _surf;
attribute vec4 _gi;
uniform highp sampler2D palette;
uniform mat4 worldToClip;
varying vec3 vPos,vNorm,vBase,vGI;
varying vec4 vParam;
void main(){
 vec4 p=vec4(position,1.);vec3 n=normal;
 #ifdef USE_INSTANCING
 p=instanceMatrix*p;
 #ifndef LEAVES
 mat3 m=mat3(instanceMatrix);
 n=m*(n/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
 #endif
 #endif
 vPos=(modelMatrix*p).xyz;
 #ifndef LEAVES
 vNorm=normalize(mat3(modelMatrix)*n);
 #endif
 vParam=vec4(_surf.xyz,floor(_surf.w*255.+.5));
 #ifdef LEAVES
 vBase=color.rgb;
 #else
 vBase=texelFetch(palette,ivec2(int(vParam.w),0),0).rgb;
 #endif
 vGI=3.6*_gi.xyz*_gi.xyz;
 gl_Position=worldToClip*vec4(vPos,1.);
}`;
export const fragment =
  grade +
  `
precision highp sampler2DShadow;
uniform sampler2DShadow occlusion;
uniform sampler2D blocker,sunMap,ground,probes,detail,panels;
varying vec3 vPos,vNorm,vBase,vGI;
varying vec4 vParam;
const vec3 L=vec3(-.03881537,.626055,-.77881223);
const vec3 sun=vec3(15.11,9.23221,5.12229);
const float pi=3.14159265;
vec3 shadowUV(vec3 p){return vec3((p.x+.062*p.y+8.)/16.,(-p.z-1.244*p.y+45.)/134.,1.-(p.y+2.)/24.);}
float visible(vec3 p,vec3 n){
 float nl=dot(n,L);vec3 sc=shadowUV(p+n*sign(nl)*.011+L*.005);
 if(sc.x<=0.||sc.x>=1.||sc.y<=0.||sc.y>=1.)return .58;
 #ifdef LEAVES
 return texture(occlusion,sc-vec3(0,0,.00036));
 #else
 float dz=max(0.,(textureLod(blocker,sc.xy,2.).r+sc.z-1.)*24.);
 vec2 r=clamp(dz*.009,.005,.084)*vec2(.0625,.0119);
 float f=texture(occlusion,sc)*2.;
 f+=texture(occlusion,sc+vec3(r*vec2(-.134,.652),0));
 f+=texture(occlusion,sc+vec3(r*vec2(.259,-.794),0));
 f+=texture(occlusion,sc+vec3(r*vec2(.828,.184),0));
 f+=texture(occlusion,sc+vec3(r*vec2(-.773,-.214),0));
 f+=texture(occlusion,sc+vec3(r*vec2(.342,.38),0));
 f+=texture(occlusion,sc+vec3(r*vec2(-.365,-.521),0));
 return f*.125;
 #endif
}
#if defined(VEHICLE) || defined(GLASS)
// Match the sun projection used by vehicles.cpp. Red stores disk visibility;
// green stores the highest local occluder under the canopy (in 2.12 m units).
float panelSun(vec3 p,vec3 n){
 vec2 uv=(vec2(p.x,-p.z)+vec2(.03881537,-.77881223)*(p.y/.626055)+vec2(4.,-4.))/vec2(10.,40.);
 if(any(lessThan(uv,vec2(.001)))||any(greaterThan(uv,vec2(.999)))||p.y>2.08)return visible(p,n);
 vec2 hit=textureLod(panels,uv,0.).rg;
 float bias=.019+.022*(1.-max(dot(n,L),0.));
 return hit.r*(1.-smoothstep(bias,bias+.021,hit.g*2.12-p.y));
}
#endif
vec3 env(vec3 d,float rough){
 // All four equirectangular maps are traced inside the street. Sample in the reflected view direction.
 float layer=vPos.z>2.?3.:(vPos.z< -22.?2.:(vPos.x<0.?1.:0.));
 vec2 q=vec2(atan(-d.z,d.x)*.15915494+.5,(asin(clamp(d.y,-1.,1.))*.318309886+.5));
 q.y=(clamp(q.y,.024,.976)+layer)*.25;
 vec3 e=textureLod(probes,q,clamp(rough*9.5+1.2,0.,5.)).rgb;return e*e*4.;
}
vec3 fog(vec3 lit,vec3 V){
 float t=length(vPos-cameraPosition);
 float lo=min(-cameraPosition.z,-vPos.z), hi=max(-cameraPosition.z,-vPos.z);
 float deep=clamp((hi-25.41)/max(.001,hi-lo),0.,1.)*t;
 float tr=exp(-.0036*deep);
 // A little forward scatter is visible under the canopy looking toward the sun.
 tr*=exp(-.00094*max(0.,t-12.)*pow(max(0.,dot(-V,L)),5.));
 float ph=.38+.62*pow(max(0.,dot(-V,L)),4.);
 return lit*tr+(vec3(.824,.724,.664)*ph+.105)*(1.-tr);
}
void main(){
 vec3 p=vPos,V=normalize(cameraPosition-p),n=normalize(vNorm);
 if(dot(V,n)<0.)n=-n;
 vec3 color=vBase, gi=vGI;
 int id=int(vParam.w+.5);
 #ifdef LEAVES
 vec3 flatN=normalize(cross(dFdx(p),dFdy(p)));n=flatN;
 float v=visible(p,n);float nd=dot(n,L);vec3 albedo=nd>0.?color*.54:gi*.46;
 float sky=clamp((p.y-3.)*.19,0.,1.);
 vec3 base=mix(color,gi,.29)*mix(vec3(.095,.106,.118),vec3(.375,.408,.565),sky)*(.59+.41*v);
 base*=vec3(1.14,1.19,1.38);
 vec3 lit=base+v*sun*albedo*(abs(nd)/pi)+v*sun*.021*pow(max(dot(n,normalize(V+L)),0.),28.);
 lit=mix(lit,vec3(dot(lit,vec3(.26,.63,.11))),.095);
 gl_FragColor=vec4(displayRGB(fog(lit,V)),1.);
 #else
 float rough=vParam.x,metal=vParam.y,coat=vParam.z;
 float vn=max(.001,dot(n,V));vec3 refl=reflect(-V,n);
 vec3 R=env(refl,rough);
 #ifdef GLASS
 // A rough dielectric reflection with the projected canopy interrupting the sun.
 float g=.043+.79*pow(1.-vn,5.);
 float nl=max(dot(n,L),0.);
 float nh=clamp(dot(n,normalize(V+L)),0.,1.);
 float a2=pow(max(.022,rough*.34),2.);
 float term=nh*nh*(a2-1.)+1.;
 float D=a2/(pi*term*term);
 float spec=g*D*nl/(4.*mix(vn,1.,.12)*mix(nl,1.,.12));
 float shine=spec*panelSun(p,n)*.71;
 vec3 film=color*vec3(.010,.012,.015)+R*(.083+g*1.10)+sun*min(3.5,shine);
 if(id==117)film*=vec3(.88,.76,.67);
 if(id==64)film+=R*.055+vec3(.005,.005,.004);
 if(id==64&&p.x<0.)film*=vec3(.86,.80,.74);
 gl_FragColor=vec4(displayRGB(fog(film,V)),clamp(.79+g*.2+shine*1.2,.79,.995));return;
 #else
 vec2 dpdx=dFdx(p.xz),dpdy=dFdy(p.xz);
 bool bed=p.y<.181&&n.y>.58;
 if(bed){vec2 u=(vec2(p.x,-p.z)+vec2(7.,36.))/vec2(14.,128.);if(all(greaterThan(u,vec2(0)))&&all(lessThan(u,vec2(1)))){vec3 a=textureGrad(ground,u,dpdx/vec2(14.,-128.),dpdy/vec2(14.,-128.)).rgb;gi=3.6*a*a;}}
 float v;
 #ifdef VEHICLE
 v=id==56?visible(p,n):panelSun(p,n);
 #else
 if(bed&&p.x> -5.49&&p.x<6.49&&p.z<18.99&&p.z> -44.99){v=textureGrad(sunMap,(vec2(p.x,-p.z)+vec2(5.5,19.))/vec2(12.,64.),dpdx/vec2(12.,-64.),dpdy/vec2(12.,-64.)).r;}
 else v=visible(p,n);
 #endif
 if(id==3){
   vec3 a=textureGrad(detail,p.xz*.256,dpdx*.256,dpdy*.256).rgb;float b=textureGrad(detail,p.xz*.037,dpdx*.037,dpdy*.037).b;
   color*=mix(.53,1.43,a.r)*mix(.69,1.33,b);
   n=normalize(n+vec3(a.g-.5,0.,a.b-.5)*.65);rough+=.16*(a.r-.5);
 }else if((id>=4&&id<=7)||id==14){
   vec3 a=texture(detail,vec2((p.x+p.z)*1.64,p.y*.21)).rgb;
   color*=.42+1.16*a.b;n=normalize(n+(a.rgb-.5)*.42);
 }else if((id==19||id==2||id==73||id==119||id==72||id==55||id==115||id==31||id==98)){
   vec2 xy=abs(n.x)>.64?p.zy:abs(n.y)>.64?p.xz:p.xy;
   vec3 a=texture(detail,xy*.67).rgb; color*=.825+.37*a.b;
   n=normalize(n+.046*(a.gbr-.5));
 }
 float NoL=max(dot(n,L),0.);vec3 h=normalize(V+L);
 float nh=max(0.,dot(n,h)),vh=max(0.,dot(V,h)),a=max(rough*rough,.009),a2=a*a;
 float d=nh*nh*(a2-1.)+1.;float k=(rough+1.)*(rough+1.)*.125;
 vec3 f0=mix(vec3(.04),color,metal);vec3 F=mix(f0,vec3(1),pow(1.-vh,5.));
 vec3 diffuse=(1.-metal)*color;
 if(id==56)gi=gi*.84+vec3(.026,.024,.024);
 if(id==3)gi*=vec3(1.14,1.115,1.072);
 if(id==55)gi*=vec3(.87,.85,.81);
 if(id==19||id==73||id==119||id==2)gi+=vec3(.05,.032,.023);
 if(id==33)gi*=.91;
 if(id==57)gi*=1.12;

 if(id==3)diffuse*=1.027;
 if(id==56){
   gi*=vec3(.765,.704,.722);
   gi+=vec3(.019,.009,.005)*max(0.,n.z);
 }
 if(id==55)gi*=vec3(1.32,1.35,1.45);
 if(id==4||id==5||id==7||id==14)gi*=vec3(1.25,1.28,1.34);
 if(id==115)gi*=vec3(.7686,.8316,.9072);
 if(id==2||id==19||id==73||id==119)gi+=vec3(.028,.034,.045);

 if(id==2||id==19||id==73||id==119)gi+=vec3(.035,.032,.045)*max(0.,-n.x);
 // Deep overhangs on the west row limit the diffuse sky seen by the shutters and signs.
 if(p.x< -3.7 && (id==100||id==71||id==66||id==1||id==42||id==2||id==19||id==73||id==98||id==119||id==67||id==10))gi*=vec3(.62,.57,.54);
 if(id==113)gi*=.64;
 vec3 direct=sun*v*NoL/pi;
 vec3 spec=F*(a2/max(.00001,d*d))/(4.*mix(vn,1.,k)*mix(NoL,1.,k));
 vec3 sf=mix(f0,vec3(1.),pow(1.-vn,5.)*(1.-.73*rough));
 vec3 reflected=(sf+coat*.026)*(R*.84+.16*gi)*(1.-rough*.64);
 if(id==77||id==68||id==113)reflected*=.54;

 vec3 lit=diffuse*(gi+direct)+min(spec,vec3(6.))*direct+reflected;
 if(id==56||id==55)lit=mix(lit,(diffuse*(gi+direct)+min(spec,vec3(1.3))*direct+reflected*.78),.7);
 gl_FragColor=vec4(displayRGB(fog(lit,V)),1.);
 #endif
 #endif
}`;
