// spec/app/accounts/roster.md, "A roster counts the accounts held and the ones with room, and names the active one"
lemma add_ensures(r: Roster, id: string)
  ensures (inv(r) ==> canAdd(r, id) ==> alwaysThereIsAnActiveAccountWheneverOneIsHeld(add(r, id)))
  ensures (inv(r) ==> canAdd(r, id) ==> alwaysTheCountsAgree(add(r, id)))
  ensures (inv(r) ==> canAdd(r, id) ==> alwaysAutoLeavesNoReadyAccountIdle(add(r, id)))
  ensures (inv(r) ==> canAdd(r, id) ==> alwaysAskedOnlyWhenTheActiveAccountIsSpent(add(r, id)))
  ensures (inv(r) ==> canAdd(r, id) ==> stepSwitchingLandsOnAReadyAccount(r, add(r, id), []))
{
  if inv(r) && canAdd(r, id) {
    AddUsesFilter(r, id);
    ProofLib.FilterCons((set_x: string) => !((set_x in r.members)), [id]);
    ProofLib.FilterNil((set_x: string) => !((set_x in r.members)), [id][1..]);
  }
}

// spec/app/accounts/roster.md, "Removing the active account makes another one active, a ready one first"
lemma removeActive_ensures(r: Roster, heir: string, heirSpent: bool)
  ensures (inv(r) ==> canRemoveActive(r, heir, heirSpent) ==> alwaysThereIsAnActiveAccountWheneverOneIsHeld(removeActive(r, heir, heirSpent)))
  ensures (inv(r) ==> canRemoveActive(r, heir, heirSpent) ==> alwaysTheCountsAgree(removeActive(r, heir, heirSpent)))
  ensures (inv(r) ==> canRemoveActive(r, heir, heirSpent) ==> alwaysAutoLeavesNoReadyAccountIdle(removeActive(r, heir, heirSpent)))
  ensures (inv(r) ==> canRemoveActive(r, heir, heirSpent) ==> alwaysAskedOnlyWhenTheActiveAccountIsSpent(removeActive(r, heir, heirSpent)))
  ensures (inv(r) ==> canRemoveActive(r, heir, heirSpent) ==> stepSwitchingLandsOnAReadyAccount(r, removeActive(r, heir, heirSpent), []))
{
  if inv(r) && canRemoveActive(r, heir, heirSpent) {
    RemoveActiveUsesFilter(r, heir, heirSpent);
    if heir != "" {
      ProofLib.FilterMember((set_x: string) => !((set_x in [r.active])), r.members, heir);
    }
  }
}

// spec/app/accounts/roster.md, "Removing the active account makes another one active, a ready one first"
lemma removeOther_ensures(r: Roster, id: string, spent: bool)
  ensures (inv(r) ==> canRemoveOther(r, id, spent) ==> alwaysThereIsAnActiveAccountWheneverOneIsHeld(removeOther(r, id, spent)))
  ensures (inv(r) ==> canRemoveOther(r, id, spent) ==> alwaysTheCountsAgree(removeOther(r, id, spent)))
  ensures (inv(r) ==> canRemoveOther(r, id, spent) ==> alwaysAutoLeavesNoReadyAccountIdle(removeOther(r, id, spent)))
  ensures (inv(r) ==> canRemoveOther(r, id, spent) ==> alwaysAskedOnlyWhenTheActiveAccountIsSpent(removeOther(r, id, spent)))
  ensures (inv(r) ==> canRemoveOther(r, id, spent) ==> stepSwitchingLandsOnAReadyAccount(r, removeOther(r, id, spent), []))
{
  if inv(r) && canRemoveOther(r, id, spent) {
    RemoveOtherUsesFilter(r, id, spent);
    if r.active != "" {
      ProofLib.FilterMember((set_x: string) => !((set_x in [id])), r.members, r.active);
    }
  }
}

// spec/app/accounts/roster.md, "A roster counts the accounts held and the ones with room, and names the active one"
lemma AddUsesFilter(r: Roster, id: string)
  ensures add(r, id).members == r.members + ProofLib.Filter((set_x: string) => !((set_x in r.members)), [id])
{
}

// spec/app/accounts/roster.md, "Removing the active account makes another one active, a ready one first"
lemma RemoveActiveUsesFilter(r: Roster, heir: string, heirSpent: bool)
  ensures removeActive(r, heir, heirSpent).members == ProofLib.Filter((set_x: string) => !((set_x in [r.active])), r.members)
{
}

// spec/app/accounts/roster.md, "Removing the active account makes another one active, a ready one first"
lemma RemoveOtherUsesFilter(r: Roster, id: string, spent: bool)
  ensures removeOther(r, id, spent).members == ProofLib.Filter((set_x: string) => !((set_x in [id])), r.members)
{
}
