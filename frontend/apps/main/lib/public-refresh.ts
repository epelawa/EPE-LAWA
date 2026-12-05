/**
 * Refresh cached public pages after content changes. The staff workspace and
 * the public site share one deployment and one cache; the helper lives with the
 * staff code (which main already imports) so both use the same page list.
 */
export { publicPathsFor, refreshPublic, type PublicArea } from "../../admin/lib/public-refresh";
