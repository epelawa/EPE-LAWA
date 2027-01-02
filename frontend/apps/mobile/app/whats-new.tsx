import { View,Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView } from '../src/components/ui/scroll';
import { DetailHeader,DETAIL_BAR_HEIGHT } from '../src/components/ui/detail-header';
import { AppText } from '../src/components/ui/text';
import { CURRENT_RELEASE } from '../src/features/library/whats-new';
import { LEGACY_NOTES } from '../src/features/library/release-notes';
import { colors,spacing } from '../src/theme';
export default function ReleaseHistory(){
 const insets=useSafeAreaInsets();
 const history=[...(CURRENT_RELEASE?[{id:CURRENT_RELEASE.id,title:`Version ${CURRENT_RELEASE.version}`,date:CURRENT_RELEASE.date,items:CURRENT_RELEASE.items}]:[]),{id:'legacy',title:'Earlier updates',date:null,items:LEGACY_NOTES}];
 return <View style={{flex:1,backgroundColor:colors.surface}}><DetailHeader title="What’s new"/><ScrollView contentContainerStyle={{padding:spacing.lg,paddingTop:insets.top+DETAIL_BAR_HEIGHT+spacing.md,paddingBottom:insets.bottom+spacing.xxl,gap:spacing.lg}}>
 {history.map(release=><View key={release.id} style={{gap:spacing.md}}><AppText variant="title" accessibilityRole="header">{release.title}</AppText><AppText variant="caption">{release.date??'Original release date not recorded'}</AppText>
 {release.items.filter(item=>!item.android||Platform.OS==='android').map(item=><View key={item.title} style={{gap:4}}><AppText variant="subtitle">{item.title}</AppText><AppText variant="body">{item.note}</AppText></View>)}</View>)}
 </ScrollView></View>;
}
export { RouteErrorBoundary as ErrorBoundary } from '../src/components/ui/route-error';
