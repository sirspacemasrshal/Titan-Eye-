import {useEffect,useRef,useState,type ComponentRef,type ReactNode} from 'react';
import {Animated,BackHandler,Keyboard,Platform,Pressable,ScrollView,StyleSheet,Text,TextInput,useWindowDimensions,View} from 'react-native';
import Svg,{Path} from 'react-native-svg';
import {colors} from '@/ui/theme';
import type {StopPlace} from './stops';
import type {PlaceSuggestion} from './provider';

const paths={
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
 clear:'M6 6l12 12M18 6 6 18',
 pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
 arrow:'M9 6l6 6-6 6'
};
export function Icon({name}:{name:keyof typeof paths}){
 return <Svg width={21} height={21} viewBox="0 0 24 24"><Path d={paths[name]} stroke={name==='pin'?colors.primary:colors.muted} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" fill="none"/></Svg>
}
function Option({title,address,kind,choose}:{title:string;address?:string|null;kind:'clock'|'pin'|'search';choose:()=>void}){
 return <Pressable accessibilityRole="button" onPress={choose} style={({pressed})=>[css.option,pressed&&css.pressed]}>
 <Icon name={kind}/><View style={{flex:1,gap:2}}>
 <Text numberOfLines={1} style={[css.title,kind==='pin'&&{color:colors.primary}]}>{title}</Text>
 {address?<Text style={css.address} numberOfLines={2}>{address}</Text>:null}</View>
 {kind!=='pin'?<Icon name="arrow"/>:null}
 </Pressable>
}
export function PlaceSearch({query,change,open,setOpen,history,saved,suggestions,error,select,choose,drop,children,busy}:{
 query:string;change:(v:string)=>void;open:boolean;setOpen:(v:boolean)=>void;
 history:StopPlace[];saved:StopPlace[];suggestions:PlaceSuggestion[];error:string;
 select:(p:PlaceSuggestion)=>void;choose:(p:StopPlace)=>void;drop:()=>void;children:ReactNode;busy:boolean;
}){
 const input=useRef<ComponentRef<typeof TextInput>>(null);
 const panel=useRef<ComponentRef<typeof View>>(null);
 const [opacity]=useState(()=>new Animated.Value(0));
 const {height}=useWindowDimensions();
 const typing=!!query.trim();
 useEffect(()=>{
 if(!open){opacity.setValue(0);return}
 const animation=Animated.timing(opacity,{toValue:1,duration:155,useNativeDriver:Platform.OS!=='web'});
 animation.start();
 const close=()=>{setOpen(false);input.current?.blur();return true};
 const back=BackHandler.addEventListener('hardwareBackPress',close);
 const keyboard=Keyboard.addListener('keyboardDidHide',close);
 const outside=(event:Event)=>{
 const root=panel.current as unknown as HTMLElement|null;
 if(!root?.contains(event.target as Node))close();
 };
 if(Platform.OS==='web'){
 document.addEventListener('pointerdown',outside,true);
 document.addEventListener('focusin',outside,true);
 }
 return ()=>{
 animation.stop();back.remove();keyboard.remove();
 if(Platform.OS==='web'){
 document.removeEventListener('pointerdown',outside,true);
 document.removeEventListener('focusin',outside,true);
 }
 }
 },[open,opacity,setOpen]);
 return <View>
 <View style={{marginTop:56}}>{children}</View>
 <View ref={panel} style={[css.panel,open&&css.expanded]}>
 <View style={css.field}>
 <Icon name="search"/>
 <TextInput ref={input} placeholder="Search places" accessibilityLabel="Search places" placeholderTextColor={colors.muted} style={css.input}
 autoCorrect={false} editable={!busy} value={query} onFocus={()=>setOpen(true)} onPressIn={()=>setOpen(true)}
 onChangeText={v=>{setOpen(true);change(v)}} onKeyPress={e=>{if(e.nativeEvent.key==='Escape'){setOpen(false);input.current?.blur()}}}/>
 {!!query&&<Pressable accessibilityRole="button" accessibilityLabel="Clear search" style={css.clear} onPress={()=>{change('');input.current?.focus()}}><Icon name="clear"/></Pressable>}
 </View>
 {open?<Animated.View style={{opacity,transform:[{translateY:opacity.interpolate({inputRange:[0,1],outputRange:[-4,0]})}]}}>
 <Option kind="pin" title="Drop a pin on the map" address="Choose a location manually using the map" choose={drop}/>
 <ScrollView keyboardShouldPersistTaps="always" nestedScrollEnabled style={{maxHeight:Math.max(100,Math.min(154,height*.28))}} key={typing?'results':'recent'}>
 {!typing?<>
 <Text style={css.label}>RECENT PLACES</Text>
 {history.slice(0,5).map(p=><Option kind="clock" key={p.locationId} title={p.name} address={p.address} choose={()=>choose(p)}/>)}
 {!history.length?<Text style={css.hint}>No recent places yet</Text>:null}
 </>:<>
 {suggestions.map(s=><Option kind="search" key={s.placeId} title={s.title} address={s.subtitle} choose={()=>select(s)}/>)}
 {saved.map(p=><Option kind="search" key={p.locationId} title={p.name} address={p.address} choose={()=>choose(p)}/>)}
 {error?<Text style={css.hint}>{error}</Text>:!saved.length&&!suggestions.length?<Text style={css.hint}>{query.trim().length<3?'Type at least 3 characters':'No matching places yet'}</Text>:null}
 </>}
 </ScrollView>
 </Animated.View>:null}
 </View>
 </View>
}
const css=StyleSheet.create({
 panel:{position:'absolute',top:0,left:0,right:0,zIndex:5,backgroundColor:'white',borderRadius:18,borderWidth:1,borderColor:'#dce3ea',elevation:2,boxShadow:'0 2px 5px #14202b16'},
 expanded:{elevation:7,boxShadow:'0 5px 15px #14202b26'},
 field:{flexDirection:'row',alignItems:'center',paddingLeft:14,gap:10,height:48},
 input:{flex:1,fontSize:16,color:colors.text,height:48,padding:0,outlineWidth:0},
 clear:{width:46,height:46,alignItems:'center',justifyContent:'center'},
 option:{paddingVertical:10,paddingHorizontal:13,minHeight:60,gap:12,flexDirection:'row',alignItems:'center',borderTopWidth:StyleSheet.hairlineWidth,borderColor:'#e1e6eb'},
 pressed:{backgroundColor:'#eef5fc'},
 title:{fontSize:15,fontWeight:'600',color:colors.text},
 address:{fontSize:13,lineHeight:17,color:colors.muted},
 label:{fontSize:11,letterSpacing:1,fontWeight:'700',color:colors.muted,paddingHorizontal:14,paddingVertical:10,borderTopWidth:1,borderColor:'#e1e6eb'},
 hint:{fontSize:14,color:colors.muted,paddingHorizontal:14,paddingBottom:14}
})
