// spec/app/github/index.md, "A finished sign-in adds the account GitHub says it is"
lemma finishSignIn_ensures(g: GitHub, handle: string, known: bool)
  ensures (inv(g) ==> canFinishSignIn(g, handle, known) ==> alwaysOnlyHeldAccountsCanLapse(finishSignIn(g, handle, known)))
  ensures (inv(g) ==> canFinishSignIn(g, handle, known) ==> alwaysThereIsAnActiveAccountWheneverOneIsHeld(finishSignIn(g, handle, known)))
{
  if inv(g) && canFinishSignIn(g, handle, known) {
    FinishUsesFilter(g, handle, known);
    ProofLib.FilterCons((set_x: string) => !((set_x in g.handles)), [handle]);
    ProofLib.FilterNil((set_x: string) => !((set_x in g.handles)), [handle][1..]);
    var after := finishSignIn(g, handle, known);
    forall x | x in after.lapsed
      ensures x in after.handles
    {
      ProofLib.FilterMember((set_x: string) => !((set_x in [handle])), g.lapsed, x);
    }
  }
}

// spec/app/github/index.md, "A token GitHub no longer accepts has lapsed, and signing in again restores it"
lemma lapse_ensures(g: GitHub, handle: string)
  ensures (inv(g) ==> canLapse(g, handle) ==> alwaysOnlyHeldAccountsCanLapse(lapse(g, handle)))
  ensures (inv(g) ==> canLapse(g, handle) ==> alwaysThereIsAnActiveAccountWheneverOneIsHeld(lapse(g, handle)))
{
  if inv(g) && canLapse(g, handle) {
    LapseUsesFilter(g, handle);
    ProofLib.FilterCons((set_x: string) => !((set_x in g.lapsed)), [handle]);
    ProofLib.FilterNil((set_x: string) => !((set_x in g.lapsed)), [handle][1..]);
  }
}

// spec/app/github/index.md, "Removing the active account makes another one active"
lemma removeActive_ensures(g: GitHub, heir: string)
  ensures (inv(g) ==> canRemoveActive(g, heir) ==> alwaysOnlyHeldAccountsCanLapse(removeActive(g, heir)))
  ensures (inv(g) ==> canRemoveActive(g, heir) ==> alwaysThereIsAnActiveAccountWheneverOneIsHeld(removeActive(g, heir)))
{
  if inv(g) && canRemoveActive(g, heir) {
    RemoveActiveUsesFilter(g, heir);
    var after := removeActive(g, heir);
    if heir != "" {
      ProofLib.FilterMember((set_x: string) => !((set_x in [g.active])), g.handles, heir);
    }
    forall x | x in after.lapsed
      ensures x in after.handles
    {
      ProofLib.FilterMember((set_x: string) => !((set_x in [g.active])), g.lapsed, x);
      ProofLib.FilterMember((set_x: string) => !((set_x in [g.active])), g.handles, x);
    }
  }
}

// spec/app/github/index.md, "Removing the active account makes another one active"
lemma removeOther_ensures(g: GitHub, handle: string)
  ensures (inv(g) ==> canRemoveOther(g, handle) ==> alwaysOnlyHeldAccountsCanLapse(removeOther(g, handle)))
  ensures (inv(g) ==> canRemoveOther(g, handle) ==> alwaysThereIsAnActiveAccountWheneverOneIsHeld(removeOther(g, handle)))
{
  if inv(g) && canRemoveOther(g, handle) {
    RemoveOtherUsesFilter(g, handle);
    var after := removeOther(g, handle);
    if g.active != "" {
      ProofLib.FilterMember((set_x: string) => !((set_x in [handle])), g.handles, g.active);
    }
    forall x | x in after.lapsed
      ensures x in after.handles
    {
      ProofLib.FilterMember((set_x: string) => !((set_x in [handle])), g.lapsed, x);
      ProofLib.FilterMember((set_x: string) => !((set_x in [handle])), g.handles, x);
    }
  }
}

// spec/app/github/index.md, "A finished sign-in adds the account GitHub says it is"
lemma FinishUsesFilter(g: GitHub, handle: string, known: bool)
  ensures finishSignIn(g, handle, known).handles == g.handles + ProofLib.Filter((set_x: string) => !((set_x in g.handles)), [handle])
  ensures finishSignIn(g, handle, known).lapsed == ProofLib.Filter((set_x: string) => !((set_x in [handle])), g.lapsed)
{
}

// spec/app/github/index.md, "A token GitHub no longer accepts has lapsed, and signing in again restores it"
lemma LapseUsesFilter(g: GitHub, handle: string)
  ensures lapse(g, handle).lapsed == g.lapsed + ProofLib.Filter((set_x: string) => !((set_x in g.lapsed)), [handle])
{
}

// spec/app/github/index.md, "Removing the active account makes another one active"
lemma RemoveActiveUsesFilter(g: GitHub, heir: string)
  ensures removeActive(g, heir).handles == ProofLib.Filter((set_x: string) => !((set_x in [g.active])), g.handles)
  ensures removeActive(g, heir).lapsed == ProofLib.Filter((set_x: string) => !((set_x in [g.active])), g.lapsed)
{
}

// spec/app/github/index.md, "Removing the active account makes another one active"
lemma RemoveOtherUsesFilter(g: GitHub, handle: string)
  ensures removeOther(g, handle).handles == ProofLib.Filter((set_x: string) => !((set_x in [handle])), g.handles)
  ensures removeOther(g, handle).lapsed == ProofLib.Filter((set_x: string) => !((set_x in [handle])), g.lapsed)
{
}
