import { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { Image } from 'expo-image';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView } from '../src/components/ui/scroll';
import { DetailHeader,DETAIL_BAR_HEIGHT } from '../src/components/ui/detail-header';
import { AppText } from '../src/components/ui/text';
import { Button } from '../src/components/ui/button';
import { confirmDialog } from '../src/components/ui/dialog';
import { colors,spacing } from '../src/theme';
import { cacheUsage } from '../src/lib/cache-manager';
import { ConnectionSyncPanel } from '../src/features/settings/connection-sync';
export default function Diagnostics(){
 const insets=useSafeAreaInsets();const queries=useQueryClient();
 const [message,setMessage]=useState('Run diagnostics before choosing a recovery action.');const [busy,setBusy]=useState(false);
 async function run(action:'check'|'images'|'refresh'){
  if(busy)return;
  if(action==='images'&&!await confirmDialog({title:'Clear temporary pictures?',message:'Only the image-rendering cache will be cleared. Pictures download again when needed. Drafts, unsent messages, keys, saved stories and downloaded PDFs are not removed.',confirmLabel:'Clear pictures',icon:'images-outline'}))return;
  setBusy(true);
  try{
   if(action==='images'){
    const results=await Promise.all([Image.clearDiskCache(),Image.clearMemoryCache()]);
    setMessage(results.every(Boolean)?'Temporary pictures cleared. No saved documents, drafts or pending writes were removed.':'Some picture caches could not be cleared; saved data was not reset.');
   }else if(action==='refresh'){
    await queries.refetchQueries({type:'active',predicate:q=>q.state.status==='error'});
    const errors=queries.getQueryCache().getAll().filter(q=>q.isActive()&&q.state.status==='error').length;
    setMessage(errors?`${errors} active reads still report errors. No writes were replayed.`:'Active failed reads refreshed. No queued or uncertain writes were replayed.');
   }else{
    const network=await NetInfo.fetch();const cache=await cacheUsage();
    const failed=queries.getQueryCache().getAll().filter(q=>q.state.status==='error').length;
    setMessage(`Connection: ${network.isConnected===null?'unknown':network.isConnected?'connected':'offline'}; internet reachability: ${network.isInternetReachable===null?'unknown':network.isInternetReachable?'available':'unavailable'}. Cached data estimate: ${(cache.total/1048576).toFixed(1)} MB. Failed reads in this session: ${failed}. This does not verify every provider or pending write.`);
   }
  }catch{setMessage('Diagnostics/recovery could not be completed. No account reset or write replay was attempted.');}
  finally{setBusy(false);}
 }
 return <View style={styles.screen}><DetailHeader title="Diagnostics & recovery"/><ScrollView contentContainerStyle={{padding:spacing.lg,paddingTop:insets.top+DETAIL_BAR_HEIGHT+spacing.lg,paddingBottom:insets.bottom+spacing.xxl,gap:spacing.md}}>
 <ConnectionSyncPanel/>
 <AppText variant="body" accessibilityLiveRegion="polite">{message}</AppText>
 <Button label="Run diagnostics" disabled={busy} onPress={()=>void run('check')}/>
 <Button label="Refresh failed reads" variant="secondary" disabled={busy} onPress={()=>void run('refresh')}/>
 <Button label="Clear temporary pictures" variant="secondary" disabled={busy} onPress={()=>void run('images')}/>
 <AppText variant="caption">These actions run on this phone only. They cannot repair arbitrary bugs, permissions or outages. No sign-out, database reset, message replay or permanent-download cleanup is performed.</AppText>
 </ScrollView></View>;
}
const styles=StyleSheet.create({screen:{flex:1,backgroundColor:colors.surface}});
export { RouteErrorBoundary as ErrorBoundary } from '../src/components/ui/route-error';
