/**
 * Keeps one bad list row from taking down the whole screen: if a row throws
 * while rendering (unexpected data from the server or an old cache), only
 * that row is hidden and the error is logged; the rest of the list works.
 */
import { Component, type ReactNode } from "react";
import { reportError } from "../../lib/crash-guard";

type Props = { children: ReactNode; name: string };

export class RowBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    reportError(error, `row:${this.props.name}`);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
