<script lang="ts">
  import { t } from '../../services/i18n';

  let { total, position } = $props<{ total: number; position: number }>();
</script>

<ol class="dots" aria-label={t('onboarding.step_of', { position, total })}>
  {#each Array(total) as _, i}
    <li class:dot--active={i + 1 === position} class:dot--visited={i + 1 < position}></li>
  {/each}
</ol>

<style>
  .dots {
    display: flex;
    gap: var(--space-2);
    list-style: none;
    padding: 0;
    margin: 0;
    align-items: center;
  }
  .dots li {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-full);
    background: var(--onboarding-dot-inactive);
    transition:
      width var(--dur-travel) var(--ease-travel),
      background-color var(--dur-travel) var(--ease-travel),
      opacity var(--dur-travel) var(--ease-travel);
  }
  .dots li.dot--visited {
    background: var(--onboarding-text-secondary);
  }
  .dots li.dot--active {
    width: 24px;
    background: var(--onboarding-dot-active);
    box-shadow: 0 0 12px var(--meridian-brand-muted);
  }
</style>
