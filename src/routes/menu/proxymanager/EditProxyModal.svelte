<!--
    Edit Proxy in the iOS style: a window that grows out of the Edit button (see IosDialog), the same form as Add Proxy.
    Mounted by ProxyManager.svelte while it is open, and removed in `onclosed`. The client checks the edited proxy again and answers
    with a `proxyCheckResult`, which closes the window (the screen behind it shows the result).
-->
<script lang="ts">
    import IosDialog from "../ios/IosDialog.svelte";
    import IosButton from "../ios/IosButton.svelte";
    import ProxyFields from "./ProxyFields.svelte";
    import {editProxy as editProxyRest} from "../../../integration/rest";
    import {listen} from "../../../integration/ws";

    interface Props {
        /** The button the window grows out of. */
        anchor: () => HTMLElement | undefined;
        id: number;
        host: string;
        port: number;
        proxyType: string;
        username: string;
        password: string;
        requiresAuthentication: boolean;
        forwardAuthentication: boolean;
        proxyResourcePacks: boolean;
        proxyDns: boolean;
        /** The window was told to close and is shrinking back into its button. */
        onclosing?: () => void;
        onreopening?: () => void;
        /** The window is back in its button: remove it. */
        onclosed: () => void;
    }

    let {
        anchor,
        id,
        host: initialHost,
        port: initialPort,
        proxyType: initialType,
        username: initialUsername,
        password: initialPassword,
        requiresAuthentication: initialRequiresAuthentication,
        forwardAuthentication: initialForwardAuthentication,
        proxyResourcePacks: initialProxyResourcePacks,
        proxyDns: initialProxyDns,
        onclosing,
        onreopening,
        onclosed
    }: Props = $props();

    let dialog: ReturnType<typeof IosDialog> | undefined = $state();
    let hostField: HTMLInputElement | undefined = $state();
    // The proxy is read once, when the window opens: what is typed here is not overwritten while the list is reloaded behind it.
    let hostPort = $state(`${initialHost}:${initialPort}`);
    let proxyType = $state(initialType);
    let requiresAuthentication = $state(initialRequiresAuthentication);
    let username = $state(initialUsername);
    let password = $state(initialPassword);
    let forwardAuthentication = $state(initialForwardAuthentication);
    let proxyResourcePacks = $state(initialProxyResourcePacks);
    let proxyDns = $state(initialProxyDns);
    let busy = $state(false);

    const valid = $derived(
        /.+:[0-9]+/.test(hostPort) && (!requiresAuthentication || (username.length > 0 && password.length > 0))
    );
    const disabled = $derived(busy || !valid);

    async function editProxy() {
        if (disabled) {
            return;
        }

        const [host, port] = hostPort.split(":");

        busy = true;
        try {
            await editProxyRest(
                id,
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
            console.warn("[EditProxy] the client did not get the changes", error);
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
           title="Edit Proxy"
           label="Edit"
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
                 onenter={editProxy}/>

    <div class="actions">
        <IosButton variant="primary" {disabled} onclick={editProxy}>{busy ? "Checking…" : "Save"}</IosButton>
    </div>
</IosDialog>

<style>
    .actions {
        margin-top: auto;
        display: grid;
    }
</style>
