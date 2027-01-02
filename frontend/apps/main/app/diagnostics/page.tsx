import type {Metadata} from 'next';
import {PageFrame,PageIntro} from '../../components/design-system';
import WebsiteDiagnostics from '../../components/website-diagnostics';
export const metadata:Metadata={title:'Diagnostics & recovery',robots:{index:false,follow:false}};
export default function DiagnosticsPage(){return <PageFrame><PageIntro title="Diagnostics & recovery" description="Check this browser without resetting your account or saved work."/><WebsiteDiagnostics/></PageFrame>;}
