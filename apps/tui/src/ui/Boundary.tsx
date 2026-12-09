import { Box, Text, useInput } from "ink";
import { Component, type ReactNode } from "react";

function Fallen({ error, active, retry }: { error: string; active: boolean; retry: () => void }) {
  useInput((input) => { if (input === "r") retry(); }, { isActive: active });
  return (
    <Box flexDirection="column">
      <Text color="red" wrap="wrap">✗ This area could not be shown: {error}</Text>
      <Text color="gray">r tries again · 1-5 go to another area · the loops keep running</Text>
    </Box>
  );
}

interface BoundaryProps {
  readonly active: boolean;
  readonly children: ReactNode;
}

interface BoundaryState {
  readonly error: string;
}

export class Boundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { error: "" };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error: error instanceof Error ? error.message : "Something went wrong" };
  }

  override render() {
    if (this.state.error === "") return this.props.children;
    return <Fallen error={this.state.error} active={this.props.active} retry={() => { this.setState({ error: "" }); }} />;
  }
}
