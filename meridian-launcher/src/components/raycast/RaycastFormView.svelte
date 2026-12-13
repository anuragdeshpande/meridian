<script lang="ts">
  import { untrack } from 'svelte';
  import { ActionContext } from 'meridian-sdk/contracts';
  import Checkbox from '../base/Checkbox.svelte';
  import Input from '../base/Input.svelte';
  import Select from '../base/Select.svelte';
  import Textarea from '../base/Textarea.svelte';
  import { executeRaycastAction } from './actionExecutor';
  import {
    extractDropdownOptions,
    flattenActionPanel,
    getCallbackId,
    getSlotNode,
    type FlattenedAction,
    type SerializedVNode,
  } from './types';
  import { actionService } from '../../services/action/actionService.svelte';
  import { raycastExtensionService } from '../../services/raycast/raycastExtensionService.svelte';

  let {
    node,
    extensionId,
  }: {
    node: SerializedVNode;
    extensionId: string;
  } = $props();

  let values = $state<Record<string, unknown>>({});

  // Seed initial/controlled values from Form child props
  $effect(() => {
    const next: Record<string, unknown> = { ...untrack(() => values) };
    for (const child of node.children) {
      const id = typeof child.props.id === 'string' ? child.props.id : '';
      if (!id) continue;
      if (child.props.value !== undefined) {
        next[id] = child.props.value;
      } else if (!(id in next)) {
        if (child.props.defaultValue !== undefined) {
          next[id] = child.props.defaultValue;
        } else if (child.type === 'Form.Checkbox') {
          next[id] = false;
        } else if (child.type === 'Form.Dropdown') {
          const dd = extractDropdownOptions(child);
          next[id] = dd?.options[0]?.value ?? '';
        } else if (child.type === 'Form.TagPicker' || child.type === 'Form.FilePicker') {
          next[id] = [];
        } else {
          next[id] = '';
        }
      }
    }
    values = next;
  });

  function updateField(field: SerializedVNode, id: string, val: unknown) {
    values = { ...values, [id]: val };
    const onChange = getCallbackId(field.props, 'onChange');
    if (onChange) {
      void raycastExtensionService.dispatchEvent(onChange, [val]);
    }
  }

  const actions: FlattenedAction[] = $derived(flattenActionPanel(getSlotNode(node, 'actions')));

  $effect(() => {
    const list = actions;
    untrack(() => {
      actionService.setContext(ActionContext.EXTENSION_VIEW, extensionId);
      actionService.clearActionsForExtension(extensionId);
      list.forEach((act, idx) => {
        actionService.registerAction({
          id: `act_${extensionId}_${act.id}`,
          title: act.title,
          extensionId,
          category: act.section,
          context: ActionContext.EXTENSION_VIEW,
          primary: idx === 0,
          destructive: act.style === 'destructive',
          confirm: act.style === 'destructive' ? true : undefined,
          shortcut: act.shortcut,
          execute: () => executeRaycastAction(extensionId, act, values),
        });
      });
    });
    return () => {
      untrack(() => {
        actionService.clearActionsForExtension(extensionId);
      });
    };
  });
</script>

<form
  class="rc-form custom-scrollbar"
  onsubmit={(e) => {
    e.preventDefault();
    const submitAction = actions.find((a) => a.type === 'Action.SubmitForm') ?? actions[0];
    if (submitAction) {
      void executeRaycastAction(extensionId, submitAction, values);
    }
  }}
>
  {#each node.children as child (child.id)}
    {#if child.type === 'Form.Separator'}
      <div class="rc-form-sep"></div>
    {:else if child.type === 'Form.Description'}
      <div class="rc-form-row">
        <span class="rc-form-label">{child.props.title ?? ''}</span>
        <p class="rc-form-desc">{child.props.text ?? ''}</p>
      </div>
    {:else if typeof child.props.id === 'string'}
      {@const fieldId = child.props.id}
      <div class="rc-form-row">
        <label class="rc-form-label" for="rc-field-{fieldId}">
          {child.props.title ?? fieldId}
        </label>
        <div class="rc-form-control">
          {#if child.type === 'Form.TextField' || child.type === 'Form.PasswordField'}
            <Input
              id="rc-field-{fieldId}"
              type={child.type === 'Form.PasswordField' ? 'password' : 'text'}
              value={String(values[fieldId] ?? '')}
              placeholder={typeof child.props.placeholder === 'string'
                ? child.props.placeholder
                : ''}
              oninput={(e) => updateField(child, fieldId, (e.target as HTMLInputElement).value)}
            />
          {:else if child.type === 'Form.TextArea'}
            <Textarea
              id="rc-field-{fieldId}"
              rows={4}
              value={String(values[fieldId] ?? '')}
              placeholder={typeof child.props.placeholder === 'string'
                ? child.props.placeholder
                : ''}
              oninput={(e) => updateField(child, fieldId, (e.target as HTMLTextAreaElement).value)}
            />
          {:else if child.type === 'Form.Checkbox'}
            <div class="rc-checkbox-line">
              <Checkbox
                checked={Boolean(values[fieldId])}
                onchange={(checked) => updateField(child, fieldId, checked)}
              />
              {#if typeof child.props.label === 'string'}
                <span class="rc-checkbox-label">{child.props.label}</span>
              {/if}
            </div>
          {:else if child.type === 'Form.Dropdown'}
            {@const dd = extractDropdownOptions(child)}
            {#if dd}
              <Select
                value={String(values[fieldId] ?? dd.options[0]?.value ?? '')}
                options={dd.options.map((o) => ({ value: o.value, label: o.title }))}
                onchange={(v) => updateField(child, fieldId, v)}
              />
            {/if}
          {:else}
            <Input
              id="rc-field-{fieldId}"
              value={String(values[fieldId] ?? '')}
              placeholder={typeof child.props.placeholder === 'string'
                ? child.props.placeholder
                : ''}
              oninput={(e) => updateField(child, fieldId, (e.target as HTMLInputElement).value)}
            />
          {/if}
          {#if typeof child.props.error === 'string' && child.props.error}
            <span class="rc-form-error">{child.props.error}</span>
          {:else if typeof child.props.info === 'string' && child.props.info}
            <span class="rc-form-info">{child.props.info}</span>
          {/if}
        </div>
      </div>
    {/if}
  {/each}
</form>

<style>
  .rc-form {
    height: 100%;
    overflow-y: auto;
    padding: var(--space-5);
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  .rc-form-sep {
    height: 1px;
    background: var(--border-color);
  }

  .rc-form-row {
    display: grid;
    grid-template-columns: 180px 1fr;
    align-items: start;
    gap: var(--space-4);
  }

  .rc-form-label {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    color: var(--text-secondary);
    text-align: right;
    padding-top: var(--space-2);
  }

  .rc-form-control {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }

  .rc-form-desc {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
    padding-top: var(--space-2);
  }

  .rc-checkbox-line {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding-top: var(--space-2);
  }

  .rc-checkbox-label {
    font-size: var(--font-size-sm);
    color: var(--text-primary);
  }

  .rc-form-error {
    font-size: var(--font-size-xs);
    color: var(--accent-danger);
  }

  .rc-form-info {
    font-size: var(--font-size-xs);
    color: var(--text-tertiary);
  }
</style>
