/**
 * Arrangement of a sequence before the server checks the order.
 * This reducer never awards points and never decides correctness.
 */

export interface SequenceBoardState {
  readonly order: readonly string[];
  readonly initialOrder: readonly string[];
  readonly selectedIndex: number | null;
}

export type SequenceBoardCommand =
  | { readonly type: "move"; readonly from: number; readonly to: number }
  | { readonly type: "move_up"; readonly index: number }
  | { readonly type: "move_down"; readonly index: number }
  | { readonly type: "select"; readonly index: number }
  | { readonly type: "move_selected_to"; readonly index: number }
  | { readonly type: "submit" }
  | { readonly type: "reset" };

export type SequenceBoardResult =
  | {
      readonly ok: true;
      readonly state: SequenceBoardState;
      readonly submission: readonly string[] | null;
    }
  | { readonly ok: false; readonly code: "invalid_move" };

export function createSequenceBoard(itemIds: readonly string[]): SequenceBoardState {
  return {
    order: [...itemIds],
    initialOrder: [...itemIds],
    selectedIndex: null,
  };
}

export function reduceSequenceBoard(
  state: SequenceBoardState,
  command: SequenceBoardCommand,
): SequenceBoardResult {
  switch (command.type) {
    case "move":
      return move(state, command.from, command.to);
    case "move_up":
      return command.index <= 0 ? invalid() : move(state, command.index, command.index - 1);
    case "move_down":
      return command.index >= state.order.length - 1
        ? invalid()
        : move(state, command.index, command.index + 1);
    case "select":
      return select(state, command.index);
    case "move_selected_to":
      return state.selectedIndex === null
        ? invalid()
        : move(state, state.selectedIndex, command.index);
    case "submit":
      return state.order.length === 0 ? invalid() : ok(state, [...state.order]);
    case "reset":
      return ok(
        {
          order: [...state.initialOrder],
          initialOrder: [...state.initialOrder],
          selectedIndex: null,
        },
        null,
      );
    default: {
      const unreachable: never = command;
      return unreachable;
    }
  }
}

function move(state: SequenceBoardState, from: number, to: number): SequenceBoardResult {
  const order = reorder(state.order, from, to);
  if (order === null) {
    return invalid();
  }
  return ok(
    {
      ...state,
      order,
      selectedIndex: movedSelection(state.selectedIndex, from, to),
    },
    null,
  );
}

function select(state: SequenceBoardState, index: number): SequenceBoardResult {
  if (!Number.isInteger(index) || index < 0 || index >= state.order.length) {
    return invalid();
  }
  return ok(
    {
      ...state,
      selectedIndex: state.selectedIndex === index ? null : index,
    },
    null,
  );
}

function reorder(order: readonly string[], from: number, to: number): readonly string[] | null {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    from >= order.length ||
    to >= order.length
  ) {
    return null;
  }
  if (from === to) {
    return [...order];
  }
  const next = [...order];
  const [item] = next.splice(from, 1);
  if (item === undefined) {
    return null;
  }
  next.splice(to, 0, item);
  return next;
}

function movedSelection(selected: number | null, from: number, to: number): number | null {
  if (selected === null || from === to) {
    return selected;
  }
  if (selected === from) {
    return to;
  }
  if (from < to && selected > from && selected <= to) {
    return selected - 1;
  }
  if (to < from && selected >= to && selected < from) {
    return selected + 1;
  }
  return selected;
}

function ok(state: SequenceBoardState, submission: readonly string[] | null): SequenceBoardResult {
  return { ok: true, state, submission };
}

function invalid(): SequenceBoardResult {
  return { ok: false, code: "invalid_move" };
}
