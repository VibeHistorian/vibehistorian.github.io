import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PART_CONTROLS } from '../../core/music/part-settings';
import { PART_CONTROL_GROUPS, partControlGroup } from '../part-settings/part-control-groups';
import type { ArrangedPart } from '../../core/music/part-role';
import type { PartSettingsScope } from '../../core/project/part-settings-scope';
import { ProjectService } from '../../core/project/project.service';

const DEFAULT_CATEGORIES = ['pitch', 'shape', 'dynamics', 'timing'] as const;

@Component({
  selector: 'vc-morph-inverse-dialog',
  templateUrl: './morph-inverse-dialog.component.html',
  styleUrl: './morph-inverse-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MorphInverseDialogComponent {
  readonly data = inject<{ scope: PartSettingsScope; role: ArrangedPart }>(DIALOG_DATA);
  readonly dialog = inject(DialogRef);
  private readonly projects = inject(ProjectService);
  readonly selectedCategories = signal<readonly string[]>(DEFAULT_CATEGORIES);
  readonly error = signal('');
  readonly categories = computed(() => {
    const available = new Set(PART_CONTROLS[this.data.role].map(control => partControlGroup(control.key)));
    return PART_CONTROL_GROUPS.filter(group => available.has(group.id));
  });

  isSelected(id: string): boolean { return this.selectedCategories().includes(id); }
  toggle(id: string, checked: boolean): void {
    const selected = new Set(this.selectedCategories());
    checked ? selected.add(id) : selected.delete(id);
    this.selectedCategories.set([...selected]);
  }

  apply(): void {
    const selected = new Set(this.selectedCategories());
    const keys = PART_CONTROLS[this.data.role].filter(control => selected.has(partControlGroup(control.key)))
      .map(control => control.key);
    const result = this.projects.morphInverse(this.data.scope, keys);
    if (result === 'invalid') this.error.set(this.projects.generationError() ?? 'Could not apply this inverse.');
    else this.dialog.close(result);
  }
}
