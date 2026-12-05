<!--
    Add Proxy in the iOS style: a window that grows out of the Add Proxy button (see IosDialog), like Add Server / Add Account.
    Mounted by ProxyManager.svelte while it is open, and removed in `onclosed`.

    The client checks the proxy before it keeps it and answers with a `proxyCheckResult` (working or not): that is what closes the
    window (the screen behind it shows the result), so the button reads "Checking…" until then.
-->
<script lang="ts">
    import IosDialog from "../ios/IosDialog.svelte";
    import IosButton from "../ios/IosButton.svelte";
    import IosButtonGrid from "../ios/IosButtonGrid.svelte";
    import ProxyFields from "./ProxyFields.svelte";
    import {addProxy as addProxyRest, browse} from "../../../integration/rest";
    import {listen} from "../../../integration/ws";

    interface Props {
        /** The button the window grows out of. */
        anchor: () => HTMLElement | undefined;
        /** The window was told to close and is shrinking back into its button. */
        onclosing?: () => void;
        onreopening?: () => void;
        /** The window is back in its button: remove it. */
        onclosed: () => void;
    }

    let {anchor, onclosing, onreopening, onclosed}: Props = $props();

    let dialog: ReturnType<typeof IosDialog> | undefined = $state();
    let hostField: HTMLInputElement | undefined = $state();
    let hostPort = $state("");
    let proxyType = $state("SOCKS5");
    let requiresAuthentication = $state(false);
    let username = $state("");
    let password = $state("");
    let forwardAuthentication = $state(false);
    let proxyResourcePacks = $state(false);
    let proxyDns = $state(false);
    let busy = $state(false);

    const valid = $derived(
        /.+:[0-9]+/.test(hostPort) && (!requiresAuthentication || (username.length > 0 && password.length > 0))
    );
    const disabled = $derived(busy || !valid);

    async function addProxy() {
        if (disabled) {
            return;
        }

        const [host, port] = hostPort.split(":");

        busy = true;
        try {
            await addProxyRest(
                host,
                parseInt(port),
                requiresAuthentication ? username : "",
                requiresAuthentication ? password : "",
                proxyType,
                forwardAuthentication,
                proxyResourcePacks,
                proxyDns
            );
        } catch (error) {
            // the client was not reached: the window stays open so the entry can be sent again
            console.warn("[AddProxy] the client did not get the proxy", error);
            busy = false;
        }
    }

    // Only the answer to this window's own request closes it (a check started on the screen behind it must not).
    listen("proxyCheckResult", () => {
        if (busy) {
            busy = false;
            dialog?.close();
        }
    });
</script>

<IosDialog bind:this={dialog}
           title="Add Proxy"
           {anchor}
           size={{width: 580, height: 620}}
           onopened={() => hostField?.focus({preventScroll: true})}
           {onclosing}
           {onreopening}
           {onclosed}>
    <ProxyFields bind:hostPort
                 bind:proxyType
                 bind:requiresAuthentication
                 bind:username
                 bind:password
                 bind:forwardAuthentication
                 bind:proxyResourcePacks
                 bind:proxyDns
                 bind:element={hostField}
                 onenter={addProxy}/>

    <div class="actions">
        <IosButtonGrid template="minmax(0, 1fr) minmax(0, 1.6fr)">
            <IosButton onclick={() => browse("PROXY_WEBSITE")}>Get Proxy</IosButton>
            <IosButton variant="primary" {disabled} onclick={addProxy}>{busy ? "Checking…" : "Add Proxy"}</IosButton>
        </IosButtonGrid>
    </div>
</IosDialog>

<style>
    .actions {
        margin-top: auto;
        display: grid;
    }
</style>
