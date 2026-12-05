<!--
    The fields of the Add Proxy / Edit Proxy dialogs (the same form, so it is written once): Host:Port, the proxy type, the
    credentials and the three forwarding switches, as the glass rows of the other iOS dialogs.

    A dialog has a fixed size (see IosDialog), so the credentials do not appear and disappear: they are always on their line, side by
    side, and dimmed (and out of reach) while "Requires Authentication" is off.
-->
<script lang="ts">
    import IosField from "../ios/IosField.svelte";
    import IosSegmented from "../ios/IosSegmented.svelte";
    import IosToggleRow from "../ios/IosToggleRow.svelte";

    const PROXY_TYPES = ["HTTP", "SOCKS5"];

    interface Props {
        hostPort?: string;
        proxyType?: string;
        requiresAuthentication?: boolean;
        username?: string;
        password?: string;
        forwardAuthentication?: boolean;
        proxyResourcePacks?: boolean;
        proxyDns?: boolean;
        /** The Host:Port <input>, for focusing it. */
        element?: HTMLInputElement;
        /** Enter in a text field: send the form. */
        onenter?: () => void;
    }

    let {
        hostPort = $bindable(""),
        proxyType = $bindable("SOCKS5"),
        requiresAuthentication = $bindable(false),
        username = $bindable(""),
        password = $bindable(""),
        forwardAuthentication = $bindable(false),
        proxyResourcePacks = $bindable(false),
        proxyDns = $bindable(false),
        element = $bindable(),
        onenter
    }: Props = $props();
</script>

<IosField label="Host:Port" placeholder="127.0.0.1:1080" bind:value={hostPort} bind:element {onenter}/>
<IosSegmented label="Proxy Type" options={PROXY_TYPES} bind:value={proxyType}/>
<IosToggleRow label="Requires Authentication" bind:value={requiresAuthentication}/>

<div class="credentials" class:off={!requiresAuthentication} inert={!requiresAuthentication}>
    <IosField label="Username" bind:value={username} {onenter}/>
    <IosField label="Password" type="password" bind:value={password} {onenter}/>
</div>

<IosToggleRow label="Forward Microsoft Authentication" bind:value={forwardAuthentication}/>
<IosToggleRow label="Proxy Resource Packs" bind:value={proxyResourcePacks}/>
<IosToggleRow label="Proxy DNS" bind:value={proxyDns}/>

<style>
    .credentials {
        flex: none;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
        transition: opacity 0.2s;
    }

    .credentials.off {
        opacity: 0.4;
    }

    @media (prefers-reduced-motion: reduce) {
        .credentials {
            transition: none;
        }
    }
</style>
