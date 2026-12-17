export type CommandErrorCode = "validation" | "conflict" | "not-found";

/** Expected failure of a core command. Adapters map `code` to exit codes / HTTP statuses. */
export class CommandError extends Error {
  constructor(
    readonly code: CommandErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CommandError";
  }
}
