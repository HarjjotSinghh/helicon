import { ArrowSquareOutIcon } from "../ui/icons.js";
import { useEffect, useId, useState, type FormEvent } from "react";
import { useApp, useController } from "../../app/context.js";
import { Modal } from "../ui/overlays.js";
import { Button, Spinner, cn } from "../ui/primitives.js";
import { INPUT_CLASS, OpenLinkButton } from "./parts.js";

/**
 * Signing in to a remote server. Muse opens the browser itself on this computer; for a Muse on another
 * one the page is opened from here, and the address it ends on has to be pasted back.
 */
export function McpLoginModal(props: { returnFocus: () => void }) {
  const controller = useController();
  const signIn = useApp((s) => s.mcpLogin);
  const [address, setAddress] = useState("");
  const [stuck, setStuck] = useState(false);
  const id = useId();
  const loginId = signIn?.login?.id;

  useEffect(() => {
    setAddress("");
    setStuck(false);
  }, [loginId]);

  const login = signIn?.login ?? null;
  const paste = login?.paste === true || stuck;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (address.trim()) void controller.mcp.finishLogin(address.trim());
  }

  return (
    <Modal
      open={signIn !== null}
      onOpenChange={(open) => !open && controller.mcp.closeLogin()}
      returnFocus={props.returnFocus}
      title={`Sign in to ${signIn?.name ?? ""}`}
    >
      {!signIn ? null : !login ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted">
          <Spinner size={13} /> Asking Muse Code for the sign-in page…
        </p>
      ) : login.state === "failed" ? (
        <>
          <p role="alert" className="mt-4 text-sm text-pretty [overflow-wrap:anywhere] text-fg">
            {login.message ?? "The sign-in did not finish."}
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => controller.mcp.closeLogin()}>
              Close
            </Button>
            <Button variant="primary" onClick={() => void controller.mcp.beginLogin(signIn.scope, signIn.name)}>
              Try again
            </Button>
          </div>
        </>
      ) : (
        <form onSubmit={submit} className="mt-3 flex flex-col gap-4">
          <p className="text-sm text-pretty text-muted">
            {login.paste
              ? "Open the sign-in page and finish there. It ends on a page that does not load. Copy that page's address and paste it here."
              : stuck
                ? "Copy the address of the page that does not load and paste it here."
                : "Muse Code opened the sign-in page in your browser. Finish there and this window closes by itself."}
          </p>
          {paste ? (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted" htmlFor={id}>
                Address of the last page
              </label>
              <input
                id={id}
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                autoFocus={stuck}
                value={address}
                placeholder="http://127.0.0.1/callback?code="
                aria-invalid={signIn.problem !== null}
                aria-describedby={signIn.problem ? `${id}-problem` : undefined}
                onChange={(event) => setAddress(event.target.value)}
                className={cn(INPUT_CLASS, "font-mono text-xs")}
              />
              {signIn.problem ? (
                <p id={`${id}-problem`} role="alert" className="text-xs text-pretty text-danger-text">
                  {signIn.problem}
                </p>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setStuck(true)}
              className="self-start text-xs text-muted underline decoration-line-strong underline-offset-4 transition-colors duration-100 hover:text-fg"
            >
              The browser ended on a page that does not load
            </button>
          )}
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => controller.mcp.closeLogin()}>
              Cancel
            </Button>
            {login.url ? (
              <OpenLinkButton href={login.url} quiet={paste && address.trim() !== ""}>
                <ArrowSquareOutIcon size={14} /> {login.paste ? "Open sign-in page" : "Open it again"}
              </OpenLinkButton>
            ) : null}
            {paste ? (
              <Button type="submit" variant={address.trim() ? "primary" : "secondary"} disabled={!address.trim()} loading={signIn.sending}>
                Finish sign-in
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </Modal>
  );
}
